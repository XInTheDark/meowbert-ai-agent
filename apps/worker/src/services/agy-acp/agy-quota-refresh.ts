import { computeNextAntigravityQuotaCheckMs } from "@meowbert/shared";
import { decryptAntigravitySecret } from "@meowbert/shared/antigravity-crypto";
import { probeAntigravityUsage } from "@meowbert/shared/antigravity-usage-probe";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import { loadRotationSettings } from "./agy-rotation-state.js";

const POLL_INTERVAL_MS = 30_000;
const CHECKS_PER_POLL = 3;
const PROBE_STAGGER_MS = 3_000;
const QUICK_REFRESH_DELAY_SECONDS = 15;

interface DueCredential {
  id: string;
  oauth_token_encrypted: string;
  acp_auth_state_encrypted: string;
  is_active: boolean;
}

const inFlightFailureChecks = new Map<string, Promise<void>>();

function waitStagger(delayMs: number, signal?: AbortSignal): Promise<boolean> {
  if (delayMs <= 0) return Promise.resolve(!signal?.aborted);
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// The claim pushes the next check out, so other workers skip the account and a crash only delays it.
// Refreshes all included accounts when rotation is on, or the selected account when rotation is off.
async function claimDueCredentials(limit: number, rotationEnabled: boolean): Promise<DueCredential[]> {
  const result = await query<DueCredential>(
    `UPDATE antigravity_credentials
        SET quota_next_check_at = now() + interval '2 minutes'
      WHERE id IN (
        SELECT id FROM antigravity_credentials
         WHERE (CASE WHEN $2 THEN rotation_included ELSE is_selected END)
           AND quota_next_check_at <= now()
         ORDER BY quota_next_check_at, id
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted,
        (last_picked_at > now() - interval '15 minutes'
          OR EXISTS (
            SELECT 1 FROM antigravity_account_leases lease
             WHERE lease.credential_id = antigravity_credentials.id
               AND lease.purpose = 'session'
               AND lease.expires_at > now()
          )) AS is_active`,
    [limit, rotationEnabled]
  );
  return result.rows;
}

async function refreshCredential(credential: DueCredential): Promise<void> {
  try {
    const usage = await probeAntigravityUsage({
      oauthTokenJson: decryptAntigravitySecret(credential.oauth_token_encrypted, config.security.jwtSecret),
      acpAuthStateJson: decryptAntigravitySecret(credential.acp_auth_state_encrypted, config.security.jwtSecret)
    });
    const groups = usage.groups.map((group) => ({ ...group, raw: {} }));
    const nextCheckAt = new Date(computeNextAntigravityQuotaCheckMs({
      groups,
      active: credential.is_active,
      now: Date.now()
    }));
    await query(
      `UPDATE antigravity_credentials
          SET quota_groups_json = $2::jsonb, quota_checked_at = now(), quota_error = NULL,
              quota_next_check_at = $3
        WHERE id = $1`,
      [credential.id, JSON.stringify(groups), nextCheckAt]
    );
  } catch (error) {
    await query(
      `UPDATE antigravity_credentials
          SET quota_error = $2, quota_next_check_at = now() + interval '10 minutes'
        WHERE id = $1`,
      [credential.id, (error instanceof Error ? error.message : String(error)).slice(0, 300)]
    );
  }
}

export async function refreshDueAgyQuotas(options: { signal?: AbortSignal; staggerMs?: number } = {}): Promise<void> {
  const settings = await loadRotationSettings();
  const due = await claimDueCredentials(CHECKS_PER_POLL, settings.enabled);
  const staggerMs = options.staggerMs ?? PROBE_STAGGER_MS;
  for (let index = 0; index < due.length; index++) {
    if (options.signal?.aborted) break;
    if (index > 0 && !(await waitStagger(staggerMs, options.signal))) break;
    await refreshCredential(due[index]);
  }
}

/**
 * Pulls an account's next quota check forward after a run finishes or an activation ping runs,
 * so post-run quota and newly kickstarted reset times appear promptly.
 */
export async function scheduleQuickQuotaRefresh(
  credentialId: string,
  options: { delaySeconds?: number; force?: boolean } = {}
): Promise<void> {
  const delaySeconds = Math.max(1, Math.floor(options.delaySeconds ?? QUICK_REFRESH_DELAY_SECONDS));
  const freshnessGuard = options.force
    ? ""
    : " AND (quota_checked_at IS NULL OR quota_checked_at < now() - interval '45 seconds')";
  await query(
    `UPDATE antigravity_credentials
        SET quota_next_check_at = LEAST(quota_next_check_at, now() + ($2::integer * interval '1 second'))
      WHERE id = $1${freshnessGuard}`,
    [credentialId, delaySeconds]
  );
}

/**
 * Reads the quota of an account that just hit a quota error so rotation records its real reset time.
 * Deduplicates concurrent failures on the same account without skipping after a recent routine poll.
 */
export async function checkQuotaAfterFailure(credentialId: string): Promise<void> {
  const existing = inFlightFailureChecks.get(credentialId);
  if (existing) return existing;
  const run = (async () => {
    const result = await query<DueCredential>(
      `UPDATE antigravity_credentials
          SET quota_next_check_at = now() + interval '2 minutes'
        WHERE id = $1
        RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted, true AS is_active`,
      [credentialId]
    );
    const credential = result.rows[0];
    if (credential) await refreshCredential(credential);
  })().finally(() => {
    inFlightFailureChecks.delete(credentialId);
  });
  inFlightFailureChecks.set(credentialId, run);
  return run;
}

export function startAgyQuotaRefreshLoop(): { stop: () => Promise<void> } {
  let pending: Promise<void> | null = null;
  const controller = new AbortController();
  const run = () => {
    if (controller.signal.aborted) return;
    pending ??= refreshDueAgyQuotas({ signal: controller.signal })
      .catch((error) => console.error("[agy-acp] Antigravity quota refresh failed", error))
      .finally(() => { pending = null; });
  };
  const timer = setInterval(run, POLL_INTERVAL_MS);
  run();
  return {
    stop: async () => {
      controller.abort();
      clearInterval(timer);
      await pending;
    }
  };
}
