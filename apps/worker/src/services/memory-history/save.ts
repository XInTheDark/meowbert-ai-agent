import fs from "node:fs/promises";
import {
  MEMORY_HISTORY_EVENT_CHANNEL,
  resolveMemoryHistoryTarget,
  saveMemoryHistory,
  type HistoryStepMeta
} from "@meowbert/shared/memory-history";
import { redis } from "../../lib/redis.js";
import { memoryHistoryContext } from "./context.js";
import { restoreFromStorage } from "./storage-copy.js";

export async function saveWorkspaceMemoryHistory(workspaceId: string, meta: HistoryStepMeta): Promise<void> {
  const context = memoryHistoryContext();
  const { target } = await resolveMemoryHistoryTarget(context, workspaceId);
  if (!target) return;
  const result = await saveMemoryHistory({ db: context.db, target, meta, restoreFromStorage });
  if (result.status !== "unchanged") await redis.publish(MEMORY_HISTORY_EVENT_CHANNEL, workspaceId);
}

// History never delays or fails a run.
export function saveWorkspaceMemoryHistoryInBackground(workspaceId: string, meta: HistoryStepMeta): void {
  void saveWorkspaceMemoryHistory(workspaceId, meta).catch((error) => {
    console.warn(`[memory-history] Unable to save workspace ${workspaceId}: ${error instanceof Error ? error.message : String(error)}`);
  });
}

// Task sandboxes mount the history folder read-only, which needs it to exist first.
export async function ensureMemoryHistoryFolder(workspaceId: string): Promise<void> {
  const { target } = await resolveMemoryHistoryTarget(memoryHistoryContext(), workspaceId);
  if (target?.remoteDir) await fs.mkdir(target.remoteDir, { recursive: true });
}
