import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { dropHistoryPush, historyRemoteCompacts, withHistoryLock, type MemoryHistoryTarget } from "@meowbert/shared/memory-history";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import { memoryHistoryContext, memoryHistoryError, requireMemoryHistoryTarget } from "./context.js";

const run = promisify(execFile);

// When a workspace is deleted. The history itself is among the workspace's files.
export async function removeLocalMemoryHistory(workspaceId: string): Promise<void> {
  await fs.rm(path.join(memoryHistoryContext().dataDir, workspaceId), { recursive: true, force: true });
}

// Deletes every saved version, such as after a secret was pasted into Memory. Owners only.
export async function clearMemoryHistory(workspaceId: string, userId: string): Promise<void> {
  const role = await query<{ role: string }>("SELECT role FROM workspace_members WHERE workspace_id = $1 AND user_id = $2", [workspaceId, userId]);
  if (role.rows[0]?.role !== "owner") throw memoryHistoryError("Only workspace owners can clear Memory history.", 403);
  const target = await requireMemoryHistoryTarget(workspaceId);
  await withHistoryLock(target.dir, "push", () => withHistoryLock(target.dir, "repo", async () => {
    await removeStorageCopy(target);
    await fs.rm(target.repo.gitDir, { recursive: true, force: true });
    await dropHistoryPush(memoryHistoryContext().db, workspaceId);
  }));
}

// The remote itself deletes in one call; deleting through a mount takes a call per file, which
// is the only way when the backend names no remote.
async function removeStorageCopy(target: MemoryHistoryTarget): Promise<void> {
  if (!target.remoteDir || !target.remoteUrl) return;
  const spec = target.remoteUrl.slice("rclone://".length);
  if (!historyRemoteCompacts(target.remoteUrl) || spec.startsWith(":local:")) {
    await fs.rm(target.remoteDir, { recursive: true, force: true });
    return;
  }
  const env = { ...process.env, ...(config.storage.rcloneConfigPath ? { RCLONE_CONFIG: config.storage.rcloneConfigPath } : {}) };
  await run("rclone", ["purge", spec], { env, timeout: 10 * 60_000 }).catch((error: { stderr?: string }) => {
    if (!/directory not found/i.test(error.stderr ?? "")) throw error;
  });
}
