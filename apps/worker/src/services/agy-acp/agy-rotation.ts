import {
  antigravityQuotaFamily,
  normalizeAntigravityRotationSettings,
  rankAntigravityAccounts,
  type AntigravityRotationAccount,
  type AntigravityRotationSettings,
  type RankedAntigravityAccount
} from "@meowbert/shared";
import { query } from "../../lib/db.js";

// Long enough for the next quota check to replace the guess with a real reset time.
const QUOTA_COOLDOWN_SECONDS = 10 * 60;
const QUOTA_ERROR_PATTERN = /quota|rate.?limit|usage limit|weekly limit|resource.?exhausted|too many requests|\b429\b/i;

export function isAgyQuotaError(message: string): boolean {
  return QUOTA_ERROR_PATTERN.test(message);
}

export async function loadRotationSettings(): Promise<AntigravityRotationSettings> {
  const result = await query<{ antigravity_rotation_json: unknown }>(
    "SELECT antigravity_rotation_json FROM platform_settings WHERE id = 1"
  );
  return normalizeAntigravityRotationSettings(result.rows[0]?.antigravity_rotation_json);
}

async function loadRotationAccounts(): Promise<AntigravityRotationAccount[]> {
  const result = await query<{
    id: string;
    rotation_included: boolean;
    quota_groups_json: AntigravityRotationAccount["groups"];
    quota_checked_at: Date | null;
    quota_cooldowns_json: AntigravityRotationAccount["cooldowns"];
    last_picked_at: Date | null;
  }>(
    `SELECT id, rotation_included, quota_groups_json, quota_checked_at, quota_cooldowns_json, last_picked_at
       FROM antigravity_credentials
      ORDER BY rotation_order NULLS LAST, created_at, id`
  );
  return result.rows.map((row, position) => ({
    id: row.id,
    included: row.rotation_included,
    position,
    groups: row.quota_groups_json,
    checkedAt: row.quota_checked_at?.toISOString() ?? null,
    cooldowns: row.quota_cooldowns_json,
    lastPickedAt: row.last_picked_at?.toISOString() ?? null
  }));
}

function noAccountError(ranked: RankedAntigravityAccount[]): Error {
  if (ranked.length === 0) {
    return new Error("No Antigravity account is included in rotation. Include one in Admin -> Antigravity.");
  }
  const next = ranked.map((account) => account.availableAt).filter((value): value is string => value !== null).sort()[0];
  return new Error(`Every Antigravity account in rotation is out of quota.${next ? ` The next one resets at ${next}.` : ""}`);
}

/** The account the next session should use, or null when rotation is off and the selected account applies. */
export async function pickRotationCredential(input: {
  model: string | null;
  avoidCredentialIds: ReadonlySet<string>;
}): Promise<string | null> {
  const settings = await loadRotationSettings();
  if (!settings.enabled) return null;
  const ranked = rankAntigravityAccounts({
    accounts: await loadRotationAccounts(),
    settings,
    family: antigravityQuotaFamily(input.model),
    now: Date.now()
  });
  const usable = ranked.filter((account) => account.availability !== "blocked");
  // An account that failed for another reason is still better than no account.
  const picked = usable.find((account) => !input.avoidCredentialIds.has(account.id)) ?? usable[0];
  if (!picked) throw noAccountError(ranked);
  // Pull the next check forward so an idle or newly kickstarted account gets its real reset time promptly.
  await query(
    `UPDATE antigravity_credentials
        SET last_picked_at = now(),
            quota_next_check_at = LEAST(
              quota_next_check_at,
              now() + CASE WHEN $2 THEN interval '1 minute' ELSE interval '3 minutes' END
            )
      WHERE id = $1`,
    [picked.id, Boolean(picked.needsKickstart)]
  );
  return picked.id;
}

/** Sets aside an account that ran out of quota. Returns whether rotation should move to another account. */
export async function recordRotationFailure(input: {
  credentialId: string;
  model: string | null;
  message: string;
}): Promise<boolean> {
  if (!isAgyQuotaError(input.message)) return false;
  if (!(await loadRotationSettings()).enabled) return false;
  await query(
    `UPDATE antigravity_credentials
        SET quota_cooldowns_json = quota_cooldowns_json || jsonb_build_object($2::text, $3::text),
            quota_next_check_at = now()
      WHERE id = $1`,
    [
      input.credentialId,
      antigravityQuotaFamily(input.model),
      new Date(Date.now() + QUOTA_COOLDOWN_SECONDS * 1000).toISOString()
    ]
  );
  return true;
}
