import {
  MEMORY_HISTORY_EVENT_CHANNEL,
  resolveMemoryHistoryTarget,
  saveMemoryHistory,
  type HistoryStepMeta
} from "@meowbert/shared/memory-history";
import { redis } from "../../lib/redis.js";
import { memoryHistoryContext } from "./context.js";

// Asks the worker to copy new steps to storage. The worker also looks on its own, so a missed
// event is fine and no request waits for Redis.
export function announceMemoryHistory(workspaceId: string): void {
  void redis.publish(MEMORY_HISTORY_EVENT_CHANNEL, workspaceId).catch((error) => {
    console.warn("Unable to announce new Memory history", error);
  });
}

// Saves a step after something done on the Memory page. The change itself already happened, so a
// failure here is logged rather than reported as a failed edit.
export async function saveMemoryHistoryQuietly(workspaceId: string, meta: HistoryStepMeta): Promise<void> {
  try {
    const context = memoryHistoryContext();
    const { target } = await resolveMemoryHistoryTarget(context, workspaceId);
    if (!target) return;
    const result = await saveMemoryHistory({ db: context.db, target, meta });
    if (result.status !== "unchanged") announceMemoryHistory(workspaceId);
  } catch (error) {
    console.warn(`Unable to save Memory history for workspace ${workspaceId}`, error);
  }
}
