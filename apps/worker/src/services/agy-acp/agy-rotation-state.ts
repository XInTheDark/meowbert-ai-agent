import type { PoolClient } from "pg";
import {
  normalizeAntigravityRotationSettings,
  type AntigravityAccountsInUse,
  type AntigravityRotationAccount,
  type AntigravityRotationSettings
} from "@meowbert/shared";
import { query } from "../../lib/db.js";

export interface RotationState {
  accounts: AntigravityRotationAccount[];
  inUse: AntigravityAccountsInUse;
  /** Database time, so every worker measures dwell and quota windows against the same clock. */
  now: number;
}

interface RotationStateRow {
  id: string;
  rotation_included: boolean;
  quota_groups_json: AntigravityRotationAccount["groups"];
  quota_checked_at: Date | null;
  quota_cooldowns_json: AntigravityRotationAccount["cooldowns"];
  last_picked_at: Date | null;
  rotation_current_since: Date | null;
  lease_purposes: string[] | null;
  now: Date;
}

export async function loadRotationSettings(client?: PoolClient): Promise<AntigravityRotationSettings> {
  const sql = "SELECT antigravity_rotation_json FROM platform_settings WHERE id = 1";
  const result = client
    ? await client.query<{ antigravity_rotation_json: unknown }>(sql)
    : await query<{ antigravity_rotation_json: unknown }>(sql);
  return normalizeAntigravityRotationSettings(result.rows[0]?.antigravity_rotation_json);
}

function inUseFrom(rows: RotationStateRow[]): AntigravityAccountsInUse {
  const current = rows.find((row) => row.rotation_current_since !== null);
  const leased = rows.filter((row) => (row.lease_purposes ?? []).length > 0);
  return {
    currentId: current?.id ?? null,
    currentSinceMs: current?.rotation_current_since?.getTime() ?? null,
    sessionIds: new Set(leased.filter((row) => row.lease_purposes!.includes("session")).map((row) => row.id)),
    busyIds: new Set(leased.map((row) => row.id))
  };
}

/** Call inside withRotationLock, which also clears lapsed leases first. */
export async function loadRotationState(client: PoolClient): Promise<RotationState> {
  const result = await client.query<RotationStateRow>(
    `SELECT credential.id, credential.rotation_included, credential.quota_groups_json, credential.quota_checked_at,
            credential.quota_cooldowns_json, credential.last_picked_at, credential.rotation_current_since,
            (SELECT array_agg(DISTINCT lease.purpose) FROM antigravity_account_leases lease
              WHERE lease.credential_id = credential.id) AS lease_purposes,
            now() AS now
       FROM antigravity_credentials credential
      ORDER BY credential.rotation_order NULLS LAST, credential.created_at, credential.id`
  );
  return {
    accounts: result.rows.map((row, position) => ({
      id: row.id,
      included: row.rotation_included,
      position,
      groups: row.quota_groups_json,
      checkedAt: row.quota_checked_at?.toISOString() ?? null,
      cooldowns: row.quota_cooldowns_json,
      lastPickedAt: row.last_picked_at?.toISOString() ?? null
    })),
    inUse: inUseFrom(result.rows),
    now: result.rows[0]?.now.getTime() ?? Date.now()
  };
}

/** Pulls the next quota check forward, so a newly used or kickstarted account gets its real reset time soon. */
export async function markRotationPick(client: PoolClient, input: {
  credentialId: string;
  needsKickstart: boolean;
  becomesCurrent: boolean;
}): Promise<void> {
  await client.query(
    `UPDATE antigravity_credentials
        SET last_picked_at = now(),
            quota_next_check_at = LEAST(
              quota_next_check_at,
              now() + CASE WHEN $2 THEN interval '1 minute' ELSE interval '3 minutes' END
            )
      WHERE id = $1`,
    [input.credentialId, input.needsKickstart]
  );
  if (!input.becomesCurrent) return;
  await client.query(
    "UPDATE antigravity_credentials SET rotation_current_since = NULL WHERE rotation_current_since IS NOT NULL AND id <> $1",
    [input.credentialId]
  );
  await client.query("UPDATE antigravity_credentials SET rotation_current_since = now() WHERE id = $1", [input.credentialId]);
}

/** The account smart rotation is on, or null when none has been picked yet. */
export async function loadCurrentRotationAccount(): Promise<string | null> {
  const result = await query<{ id: string }>(
    "SELECT id FROM antigravity_credentials WHERE rotation_current_since IS NOT NULL LIMIT 1"
  );
  return result.rows[0]?.id ?? null;
}
