import fs from "node:fs/promises";
import path from "node:path";
import {
  hasPendingHistoryPush,
  hasStorageHistory,
  isLockedError,
  MEMORY_HISTORY_WORKING_COPY_IDLE_DAYS,
  resolveMemoryHistoryTarget,
  withHistoryLock,
  workingCopyLastUsed
} from "@meowbert/shared/memory-history";
import { memoryHistoryContext } from "./context.js";

const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDLE_MS = MEMORY_HISTORY_WORKING_COPY_IDLE_DAYS * 86_400_000;
const MAX_PER_SWEEP = 50;

// Removes one workspace's working copy if it is idle and everything in it is on storage.
// Returns true when it was removed.
async function dropIdleWorkingCopy(workspaceId: string, now: number): Promise<boolean> {
  const context = memoryHistoryContext();
  const dir = path.join(context.dataDir, workspaceId);
  const lastUsed = await workingCopyLastUsed(dir) ?? await fs.stat(dir).then((stats) => stats.mtime, () => null);
  if (!lastUsed || now - lastUsed.getTime() < IDLE_MS) return false;
  const { target, unavailable } = await resolveMemoryHistoryTarget(context, workspaceId);
  if (unavailable === "not_found") {
    await fs.rm(dir, { recursive: true, force: true });
    return true;
  }
  // Without a copy on storage (a device workspace, or history switched off) this is the only one.
  if (!target?.remoteUrl || await hasPendingHistoryPush(context.db, workspaceId)) return false;
  return withHistoryLock(dir, "push", () => withHistoryLock(dir, "repo", async () => {
    if (!(await hasStorageHistory(target))) return false;
    await fs.rm(target.repo.gitDir, { recursive: true, force: true });
    return true;
  }), false);
}

// The server keeps working copies only for workspaces used lately; the history itself is on storage.
export async function dropIdleWorkingCopies(now = Date.now()): Promise<number> {
  const entries = await fs.readdir(memoryHistoryContext().dataDir, { withFileTypes: true }).catch(() => []);
  let dropped = 0;
  for (const entry of entries) {
    if (dropped >= MAX_PER_SWEEP) break;
    if (!entry.isDirectory() || !WORKSPACE_ID.test(entry.name)) continue;
    try {
      if (await dropIdleWorkingCopy(entry.name, now)) dropped += 1;
    } catch (error) {
      if (!isLockedError(error)) console.warn(`[memory-history] Unable to drop the working copy of workspace ${entry.name}`, error);
    }
  }
  if (dropped > 0) console.info(`[memory-history] Dropped ${dropped} idle working ${dropped === 1 ? "copy" : "copies"}`);
  return dropped;
}
