import type { FastifyBaseLogger } from "fastify";
import {
  ensureTaskSearchIndex,
  getTaskSearchSyncBatchSize,
  getTaskSearchSyncIntervalMs,
  isTaskSearchEnabled
} from "./client.js";
import { syncClaimedTaskSearchItems } from "./sync-batch.js";
import { claimTaskSearchSyncBatch } from "./sync-queue.js";

// Slows retries while Meilisearch is unreachable, so an outage does not log an error every second.
const MAX_FAILURE_DELAY_MS = 30_000;

export function startTaskSearchSyncLoop(logger: FastifyBaseLogger): { stop: () => void } {
  if (!isTaskSearchEnabled()) {
    logger.info("[task-search] Meilisearch is not configured; task search sync is disabled.");
    return { stop: () => undefined };
  }

  const batchSize = getTaskSearchSyncBatchSize();
  const intervalMs = getTaskSearchSyncIntervalMs();
  let stopped = false;
  let timer: NodeJS.Timeout | null = null;
  let indexReady = false;
  let failures = 0;

  async function tick(): Promise<void> {
    if (stopped) {
      return;
    }

    try {
      if (!indexReady) {
        await ensureTaskSearchIndex();
        indexReady = true;
      }

      const error = await syncClaimedTaskSearchItems(await claimTaskSearchSyncBatch(batchSize));
      if (error) throw error;
      failures = 0;
    } catch (error) {
      failures += 1;
      logger.warn({ err: error }, "[task-search] Sync tick failed");
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          void tick();
        }, failures === 0 ? intervalMs : Math.max(intervalMs, Math.min(intervalMs * 2 ** Math.min(failures, 10), MAX_FAILURE_DELAY_MS)));
      }
    }
  }

  void tick();

  return {
    stop: () => {
      stopped = true;
      if (timer) {
        clearTimeout(timer);
      }
    }
  };
}
