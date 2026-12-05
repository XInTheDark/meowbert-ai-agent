import type { PackvcsRunSettings, TaskExecutionJob } from "@meowbert/shared";
import { packvcsConfigCipher } from "@meowbert/shared/packvcs-crypto";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import type { TaskDebugLogger } from "../runtime/debug-task-events.js";

interface PackvcsRow {
  rclone_config_encrypted: string | null;
  repositories: string | null;
  installation_id: string;
  revision: number;
}

async function readSettings(workspaceId: string): Promise<PackvcsRunSettings | null> {
  const result = await query<PackvcsRow>(
    `SELECT rclone_config_encrypted, repositories, installation_id, revision
       FROM workspace_packvcs_settings
      WHERE workspace_id = $1`,
    [workspaceId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    revision: row.revision,
    installationId: row.installation_id,
    rcloneConfig: row.rclone_config_encrypted
      ? packvcsConfigCipher.decrypt(row.rclone_config_encrypted, config.security.jwtSecret)
      : null,
    repositories: row.repositories
  };
}

// The credentials go only to runs that set packvcs up: read-only runs can't write the files, and
// host runs use the user's computer as it is.
export async function loadRunPackvcsSettings(input: {
  job: TaskExecutionJob;
  workspaceId: string;
  readOnly: boolean;
  debugLogger: Pick<TaskDebugLogger, "log">;
}): Promise<PackvcsRunSettings | null> {
  const target = input.job.executionTarget;
  if (input.readOnly || (target?.kind === "local" && target.mode === "host")) return null;
  try {
    return await readSettings(input.workspaceId);
  } catch (error) {
    await input.debugLogger.log("Couldn't read the workspace packvcs setup.", {
      stage: "startup.packvcs",
      phase: "error",
      error: error instanceof Error ? error.message : String(error)
    });
    return null;
  }
}
