import { syncTaskSearchDocuments } from "./indexer.js";
import {
  completeTaskSearchSyncItems,
  retryTaskSearchSyncItemsLater,
  type ClaimedTaskSearchSyncItem
} from "./sync-queue.js";

const FIRST_ATTEMPT_CHUNK_SIZE = 5;

// Tasks that already failed once are indexed alone, so one that Meilisearch rejects cannot keep
// failing the tasks it was batched with.
function chunkItems(items: ClaimedTaskSearchSyncItem[]): ClaimedTaskSearchSyncItem[][] {
  const fresh = items.filter((item) => item.attempts <= 1);
  const chunks = items.filter((item) => item.attempts > 1).map((item) => [item]);
  for (let start = 0; start < fresh.length; start += FIRST_ATTEMPT_CHUNK_SIZE) {
    chunks.push(fresh.slice(start, start + FIRST_ATTEMPT_CHUNK_SIZE));
  }
  return chunks;
}

// Settles each chunk on its own and returns the last error, if any.
export async function syncClaimedTaskSearchItems(items: ClaimedTaskSearchSyncItem[]): Promise<unknown> {
  let lastError: unknown = null;
  for (const chunk of chunkItems(items)) {
    try {
      await syncTaskSearchDocuments(chunk.map((item) => item.taskId));
      await completeTaskSearchSyncItems(chunk);
    } catch (error) {
      lastError = error;
      await retryTaskSearchSyncItemsLater(chunk, error);
    }
  }
  return lastError;
}
