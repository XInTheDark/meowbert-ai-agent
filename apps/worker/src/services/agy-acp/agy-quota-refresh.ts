import { decryptAntigravitySecret } from "@meowbert/shared/antigravity-crypto";
import { probeAntigravityUsage } from "@meowbert/shared/antigravity-usage-probe";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import { loadRotationSettings } from "./agy-rotation.js";

const POLL_INTERVAL_MS = 30_000;
const CHECKS_PER_POLL = 3;

interface DueCredential {
  id: string;
  oauth_token_encrypted: string;
  acp_auth_state_encrypted: string;
}

// The claim pushes the next check out, so other workers skip the account and a crash only delays it.
async function claimDueCredentials(): Promise<DueCredential[]> {
  const result = await query<DueCredential>(
    `UPDATE antigravity_credentials
        SET quota_next_check_at = now() + interval '2 minutes'
      WHERE id IN (
        SELECT id FROM antigravity_credentials
         WHERE rotation_included AND quota_next_check_at <= now()
         ORDER BY quota_next_check_at, id
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted`,
    [CHECKS_PER_POLL]
  );
  return result.rows;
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

export async function refreshDueAgyQuotas(): Promise<void> {
  if (!(await loadRotationSettings()).enabled) return;
  await Promise.all((await claimDueCredentials()).map(refreshCredential));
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
