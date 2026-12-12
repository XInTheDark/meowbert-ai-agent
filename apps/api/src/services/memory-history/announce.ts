import { MEMORY_HISTORY_EVENT_CHANNEL } from "@meowbert/shared/memory-history";
import { redis } from "../../lib/redis.js";

// Asks the worker to push new steps to storage, or to fetch a working copy. The worker also
// looks on its own, so a missed event is fine and no request waits for Redis.
export function announceMemoryHistory(workspaceId: string): void {
  void redis.publish(MEMORY_HISTORY_EVENT_CHANNEL, workspaceId).catch((error) => {
    console.warn("Unable to announce new Memory history", error);
  });
}
