import {
  MEMORY_HISTORY_EVENT_CHANNEL,
  resolveMemoryHistoryTarget,
  saveMemoryHistory,
  type HistoryStepMeta
} from "@meowbert/shared/memory-history";
import { redis } from "../../lib/redis.js";
import { memoryHistoryContext } from "./context.js";
import { restoreFromStorage } from "./storage-copy.js";

// A save reads every Memory file, which on network storage is slow. Taking saves one at a time
// keeps a burst of starting tasks from flooding the storage mount the tasks themselves need.
let saveQueue: Promise<void> = Promise.resolve();
const SLOW_SAVE_MS = 5_000;

export async function saveWorkspaceMemoryHistory(workspaceId: string, meta: HistoryStepMeta): Promise<void> {
  const startedAt = performance.now();
  const context = memoryHistoryContext();
  const { target, unavailable } = await resolveMemoryHistoryTarget(context, workspaceId);
  if (!target) {
    if (unavailable !== "off" && unavailable !== "memory_off") console.warn(`[memory-history] Not saving workspace ${workspaceId}: ${unavailable}`);
    return;
  }
  const result = await saveMemoryHistory({ db: context.db, target, meta, restoreFromStorage });
  const elapsedMs = Math.round(performance.now() - startedAt);
  const line = `[memory-history] Saved workspace ${workspaceId} (${meta.source}): ${result.status} in ${elapsedMs} ms`;
  if (elapsedMs >= SLOW_SAVE_MS) console.warn(`${line}, slow storage?`);
  else console.info(line);
  if (result.status !== "unchanged") await redis.publish(MEMORY_HISTORY_EVENT_CHANNEL, workspaceId);
}

// History never delays or fails a run.
export function saveWorkspaceMemoryHistoryInBackground(workspaceId: string, meta: HistoryStepMeta): void {
  saveQueue = saveQueue.then(() => saveWorkspaceMemoryHistory(workspaceId, meta)).catch((error) => {
    console.warn(`[memory-history] Unable to save workspace ${workspaceId}: ${error instanceof Error ? error.message : String(error)}`);
  });
}
