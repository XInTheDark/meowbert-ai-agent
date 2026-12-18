import { mayCheckAntigravityAccount } from "@meowbert/shared";
import { decryptAntigravitySecret } from "@meowbert/shared/antigravity-crypto";
import { probeAntigravityUsage } from "@meowbert/shared/antigravity-usage-probe";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import { holdLease, insertLease, withRotationLock, type AgyAccountLease } from "./agy-account-leases.js";
import { loadRotationSettings, loadRotationState } from "./agy-rotation-state.js";

const POLL_INTERVAL_MS = 30_000;
const CHECKS_PER_POLL = 3;

interface DueCredential {
  id: string;
  oauth_token_encrypted: string;
  acp_auth_state_encrypted: string;
}

// The claim pushes the next check out, so other workers skip the account and a crash only delays it.
// Smart rotation checks only the account it is on: one sign-in at a time, and idle accounts do not drain.
async function claimDueCredentials(limit: number, currentOnly: boolean): Promise<DueCredential[]> {
  const result = await query<DueCredential>(
    `UPDATE antigravity_credentials
        SET quota_next_check_at = now() + interval '2 minutes'
      WHERE id IN (
        SELECT id FROM antigravity_credentials
         WHERE rotation_included AND quota_next_check_at <= now()
           AND (NOT $2 OR rotation_current_since IS NOT NULL)
         ORDER BY quota_next_check_at, id
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted`,
    [limit, currentOnly]
  );
  return result.rows;
}

/** Leases an account for a quota check, or returns null when checking it now would run two accounts at once. */
async function acquireQuotaCheckLease(credentialId: string): Promise<AgyAccountLease | null> {
  const leaseId = await withRotationLock(async (client) => {
    const settings = await loadRotationSettings(client);
    const { inUse } = await loadRotationState(client);
    if (!mayCheckAntigravityAccount(settings.strategy, credentialId, inUse)) return null;
    return insertLease(client, credentialId, "probe");
  });
  return leaseId ? holdLease({ id: leaseId, credentialId, purpose: "probe" }) : null;
}

async function refreshCredential(credential: DueCredential): Promise<void> {
  try {
    const usage = await probeAntigravityUsage({
      oauthTokenJson: decryptAntigravitySecret(credential.oauth_token_encrypted, config.security.jwtSecret),
      acpAuthStateJson: decryptAntigravitySecret(credential.acp_auth_state_encrypted, config.security.jwtSecret)
    });
    // Accounts in use drain quickly; an idle one only changes when a window resets, which is already known.
    await query(
      `UPDATE antigravity_credentials
          SET quota_groups_json = $2::jsonb, quota_checked_at = now(), quota_error = NULL,
              quota_next_check_at = now() + CASE WHEN last_picked_at > now() - interval '30 minutes'
                THEN interval '3 minutes' ELSE interval '30 minutes' END
        WHERE id = $1`,
      [credential.id, JSON.stringify(usage.groups.map((group) => ({ ...group, raw: {} })))]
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

async function refreshWithLease(credential: DueCredential): Promise<void> {
  const lease = await acquireQuotaCheckLease(credential.id);
  // The claim already moved the next check out, so a skipped account is tried again later.
  if (!lease) return;
  try {
    await refreshCredential(credential);
  } finally {
    await lease.release();
  }
}

export async function refreshDueAgyQuotas(): Promise<void> {
  const settings = await loadRotationSettings();
  if (!settings.enabled) return;
  const smart = settings.strategy === "smart";
  const due = await claimDueCredentials(smart ? 1 : CHECKS_PER_POLL, smart);
  await Promise.all(due.map(refreshWithLease));
}

/**
 * Reads the quota of an account that just hit a quota error, while it is still the account in use, so
 * rotation knows when it really resets. Concurrent failures on the same account share one recent check.
 */
export async function checkQuotaBeforeLeaving(credentialId: string): Promise<void> {
  const result = await query<DueCredential>(
    `UPDATE antigravity_credentials
        SET quota_next_check_at = now() + interval '2 minutes'
      WHERE id = $1 AND (quota_checked_at IS NULL OR quota_checked_at < now() - interval '1 minute')
      RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted`,
    [credentialId]
  );
  const credential = result.rows[0];
  if (credential) await refreshWithLease(credential);
}

export function startAgyQuotaRefreshLoop(): { stop: () => Promise<void> } {
  let pending: Promise<void> | null = null;
  const run = () => {
    pending ??= refreshDueAgyQuotas()
      .catch((error) => console.error("[agy-acp] Antigravity quota refresh failed", error))
      .finally(() => { pending = null; });
  };
  const timer = setInterval(run, POLL_INTERVAL_MS);
  run();
  return { stop: async () => { clearInterval(timer); await pending; } };
}
