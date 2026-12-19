import {
  MEMORY_HISTORY_EVENT_CHANNEL,
  resolveMemoryHistoryTarget,
  saveMemoryHistory,
  type HistoryStepMeta
} from "@meowbert/shared/memory-history";
import type { SavedMemoryHistory } from "../memory/history-source.js";
import { memoryHistoryContext } from "./context.js";
import { restoreFromStorage } from "./storage-copy.js";

// A save goes over every Memory file, which on network storage is slow. Taking saves one at a time
// keeps a burst of starting tasks from flooding the storage mount the tasks themselves need.
let saveQueue: Promise<void> = Promise.resolve();
// Saves of edits made outside any run that are queued and have not started, by workspace.
const queuedOutsideSaves = new Map<string, Promise<SavedMemoryHistory | null>>();
const SLOW_SAVE_MS = 5_000;

// Returns what the search index can read from the saved history, or null when the workspace has
// no history of its Memory files here (history is off, or the files are on a device).
export async function saveWorkspaceMemoryHistory(workspaceId: string, meta: HistoryStepMeta): Promise<SavedMemoryHistory | null> {
  const startedAt = performance.now();
  const context = memoryHistoryContext();
  const { target, unavailable } = await resolveMemoryHistoryTarget(context, workspaceId);
  if (!target) {
    if (unavailable !== "off" && unavailable !== "memory_off") console.warn(`[memory-history] Not saving workspace ${workspaceId}: ${unavailable}`);
    return null;
  }
  const result = await saveMemoryHistory({ db: context.db, target, meta, restoreFromStorage });
  const elapsedMs = Math.round(performance.now() - startedAt);
  const line = `[memory-history] Saved workspace ${workspaceId} (${meta.source}): ${result.status} in ${elapsedMs} ms`;
  if (elapsedMs >= SLOW_SAVE_MS) console.warn(`${line}, slow storage?`);
  else console.info(line);
  if (result.status !== "unchanged") {
    // Redis is only needed to announce a new step; the pending push is already in the database.
    try {
      const { redis } = await import("../../lib/redis.js");
      await redis.publish(MEMORY_HISTORY_EVENT_CHANNEL, workspaceId);
    } catch (error) {
      console.warn(`[memory-history] Unable to announce saved history for workspace ${workspaceId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (result.status === "deferred" || !target.repo.workTree) return null;
  return { repo: target.repo, oversized: result.oversized };
}

// History never delays or fails a run. Resolves with what was saved, or null when nothing was.
export function saveWorkspaceMemoryHistoryInBackground(workspaceId: string, meta: HistoryStepMeta): Promise<SavedMemoryHistory | null> {
  // Runs that start together would each save the same earlier edits. One queued save covers them all.
  const queued = meta.source === "outside" ? queuedOutsideSaves.get(workspaceId) : undefined;
  if (queued) return queued;

  const save: Promise<SavedMemoryHistory | null> = saveQueue.then(() => {
    // From here on the save is reading the folder, so a later request needs a save of its own.
    if (queuedOutsideSaves.get(workspaceId) === save) queuedOutsideSaves.delete(workspaceId);
    return saveWorkspaceMemoryHistory(workspaceId, meta);
  }).catch((error) => {
    console.warn(`[memory-history] Unable to save workspace ${workspaceId}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });
  if (meta.source === "outside") queuedOutsideSaves.set(workspaceId, save);
  saveQueue = save.then(() => undefined);
  return save;
}
