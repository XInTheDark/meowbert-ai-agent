import { randomBytes } from "node:crypto";
import {
  PackvcsSettingsError,
  listRcloneRemoteNames,
  normalizePackvcsRcloneConfig,
  normalizePackvcsRepositories,
  type WorkspacePackvcsCopySource,
  type WorkspacePackvcsSettings
} from "@meowbert/shared";
import { packvcsConfigCipher } from "@meowbert/shared/packvcs-crypto";
import { secrets } from "../../lib/config.js";
import { query } from "../../lib/db.js";

interface PackvcsRow {
  rclone_config_encrypted: string | null;
  repositories: string | null;
  installation_id: string;
  updated_at: string | Date;
}

async function loadRow(workspaceId: string): Promise<PackvcsRow | null> {
  const result = await query<PackvcsRow>(
    `SELECT rclone_config_encrypted, repositories, installation_id, updated_at
       FROM workspace_packvcs_settings
      WHERE workspace_id = $1`,
    [workspaceId]
  );
  return result.rows[0] ?? null;
}

function readConfig(row: PackvcsRow | null): string | null {
  return row?.rclone_config_encrypted ? packvcsConfigCipher.decrypt(row.rclone_config_encrypted, secrets.jwtSecret) : null;
}

export async function readWorkspacePackvcsSettings(workspaceId: string): Promise<WorkspacePackvcsSettings> {
  const row = await loadRow(workspaceId);
  const config = readConfig(row);
  return {
    configured: config !== null,
    remotes: config ? listRcloneRemoteNames(config) : [],
    repositories: row?.repositories ?? null,
    installationId: row?.installation_id ?? null,
    updatedAt: row ? new Date(row.updated_at).toISOString() : null
  };
}

// Every save bumps the revision, which tells runs to replace the copy in workspace storage. The
// installation id is chosen once, since repositories name their compactors by it.
async function writeRow(input: {
  workspaceId: string;
  userId: string;
  encryptedConfig: string | null;
  repositories: string | null;
}): Promise<void> {
  await query(
    `INSERT INTO workspace_packvcs_settings
       (workspace_id, rclone_config_encrypted, repositories, installation_id, updated_by_user_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (workspace_id) DO UPDATE
       SET rclone_config_encrypted = EXCLUDED.rclone_config_encrypted,
           repositories = EXCLUDED.repositories,
           revision = workspace_packvcs_settings.revision + 1,
           updated_by_user_id = EXCLUDED.updated_by_user_id,
           updated_at = now()`,
    [input.workspaceId, input.encryptedConfig, input.repositories, `meowbert-${randomBytes(6).toString("hex")}`, input.userId]
  );
}

// A null config keeps the saved one.
export async function saveWorkspacePackvcsSettings(input: {
  workspaceId: string;
  userId: string;
  rcloneConfig: string | null;
  repositories: string | null;
}): Promise<void> {
  const config = input.rcloneConfig?.trim()
    ? normalizePackvcsRcloneConfig(input.rcloneConfig)
    : readConfig(await loadRow(input.workspaceId));
  if (!config) throw new PackvcsSettingsError("Paste your rclone.conf first.");
  await writeRow({
    workspaceId: input.workspaceId,
    userId: input.userId,
    encryptedConfig: packvcsConfigCipher.encrypt(config, secrets.jwtSecret),
    repositories: normalizePackvcsRepositories(input.repositories, listRcloneRemoteNames(config))
  });
}

export async function removeWorkspacePackvcsSettings(input: { workspaceId: string; userId: string }): Promise<void> {
  if (!await loadRow(input.workspaceId)) return;
  await writeRow({ ...input, encryptedConfig: null, repositories: null });
}

// Other workspaces this user owns that have a setup to copy.
export async function listWorkspacePackvcsCopySources(input: {
  workspaceId: string;
  userId: string;
}): Promise<WorkspacePackvcsCopySource[]> {
  const result = await query<{ id: string; name: string }>(
    `SELECT w.id, w.name
       FROM workspace_packvcs_settings p
       JOIN workspaces w ON w.id = p.workspace_id
       JOIN workspace_members m ON m.workspace_id = w.id AND m.user_id = $2 AND m.role = 'owner'
      WHERE p.rclone_config_encrypted IS NOT NULL
        AND w.id <> $1
      ORDER BY lower(w.name), w.id`,
    [input.workspaceId, input.userId]
  );
  return result.rows.map((row) => ({ workspaceId: row.id, name: row.name }));
}

// Copies the config and repository folder. The target keeps its own installation id: two
// workspaces keep separate packvcs state, so they must not pass as one installation.
export async function copyWorkspacePackvcsSettings(input: {
  workspaceId: string;
  sourceWorkspaceId: string;
  userId: string;
}): Promise<void> {
  const source = await loadRow(input.sourceWorkspaceId);
  if (!source?.rclone_config_encrypted) {
    throw new PackvcsSettingsError("That workspace has no packvcs setup to copy.");
  }
  await writeRow({
    workspaceId: input.workspaceId,
    userId: input.userId,
    encryptedConfig: source.rclone_config_encrypted,
    repositories: source.repositories
  });
}
