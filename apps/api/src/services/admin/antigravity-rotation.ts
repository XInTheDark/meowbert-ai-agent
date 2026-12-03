import {
  normalizeAntigravityRotationSettings,
  type AdminAntigravityCredential,
  type AntigravityCredentialUsageResult,
  type AntigravityRotationInput,
  type AntigravityRotationSettings
} from "@meowbert/shared";
import { query, withTransaction } from "../../lib/db.js";
import { ANTIGRAVITY_CREDENTIALS_LOCK, listAdminAntigravityCredentials } from "./antigravity-credentials.js";

export async function getAntigravityRotationSettings(): Promise<AntigravityRotationSettings> {
  const result = await query<{ antigravity_rotation_json: unknown }>(
    "SELECT antigravity_rotation_json FROM platform_settings WHERE id = 1"
  );
  return normalizeAntigravityRotationSettings(result.rows[0]?.antigravity_rotation_json);
}

export async function saveAntigravityRotation(input: AntigravityRotationInput): Promise<{
  credentials: AdminAntigravityCredential[];
  rotation: AntigravityRotationSettings;
}> {
  const { accounts, ...rotation } = input;
  return withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock($1)", [ANTIGRAVITY_CREDENTIALS_LOCK]);
    await client.query(
      "UPDATE platform_settings SET antigravity_rotation_json = $1::jsonb, updated_at = now() WHERE id = 1",
      [JSON.stringify(rotation)]
    );
    // Accounts connected after the panel loaded are not listed here; they keep their place at the end.
    await client.query(
      `UPDATE antigravity_credentials credential
          SET rotation_order = listed.position,
              rotation_included = listed.included
         FROM unnest($1::uuid[], $2::boolean[]) WITH ORDINALITY AS listed(id, included, position)
        WHERE credential.id = listed.id`,
      [accounts.map((account) => account.id), accounts.map((account) => account.included)]
    );
    // Readings go stale while rotation is off, so the worker refreshes old ones right away.
    if (rotation.enabled) {
      await client.query(
        `UPDATE antigravity_credentials
            SET quota_next_check_at = LEAST(quota_next_check_at, now())
          WHERE quota_checked_at IS NULL OR quota_checked_at < now() - interval '5 minutes'`
      );
    }
    return { credentials: await listAdminAntigravityCredentials(client), rotation };
  });
}

export async function saveAntigravityQuotaSnapshot(id: string, usage: AntigravityCredentialUsageResult): Promise<void> {
  // The raw payload is only for the panel's fallback view, so it is not kept.
  const groups = usage.groups.map((group) => ({ ...group, raw: {} }));
  await query(
    `UPDATE antigravity_credentials
        SET quota_groups_json = $2::jsonb, quota_checked_at = now(), quota_error = NULL
      WHERE id = $1`,
    [id, JSON.stringify(groups)]
  );
}
