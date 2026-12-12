import {
  deferHistoryPush,
  finishHistoryPush,
  hasHistoryRepo,
  isLockedError,
  listDueHistoryPushes,
  markHistoryPush,
  MEMORY_HISTORY_EVENT_CHANNEL,
  resolveMemoryHistoryTarget,
  saveMemoryHistory,
  trimHistory,
  withHistoryLock,
  type MemoryHistoryTarget,
  type PendingHistoryPush
} from "@meowbert/shared/memory-history";
import { redis } from "../../lib/redis.js";
import { memoryHistoryContext } from "./context.js";
import { copyHistoryToStorage, restoreFromStorage } from "./storage-copy.js";
import { dropIdleWorkingCopies } from "./working-copy-sweep.js";

const RETRY_INTERVAL_MS = 30_000;
const BATCH = 20;
const SWEEP_INTERVAL_MS = 60 * 60_000;

async function copyWorkspaceHistory(push: PendingHistoryPush, target: MemoryHistoryTarget): Promise<void> {
  const context = memoryHistoryContext();
  // The API asks for this when it found the working copy gone.
  if (!(await hasHistoryRepo(target.repo))) {
    await saveMemoryHistory({ db: context.db, target, meta: { source: "outside", title: "Other changes" }, restoreFromStorage });
  }
  const startedAt = performance.now();
  await copyHistoryToStorage(target, push.force);
  console.info(`[memory-history] Copied workspace ${target.workspaceId} to ${target.remoteUrl} in ${Math.round(performance.now() - startedAt)} ms`);
  const trimmed = await withHistoryLock(target.dir, "repo", () => trimHistory(target.repo));
  await finishHistoryPush(context.db, push);
  if (trimmed) await markHistoryPush(context.db, target.workspaceId, true);
}

export async function processHistoryPush(push: PendingHistoryPush): Promise<void> {
  const context = memoryHistoryContext();
  try {
    const { target } = await resolveMemoryHistoryTarget(context, push.workspaceId);
    // Nothing to copy: history was switched off, or the files are on a device.
    if (!target?.remoteUrl) return await finishHistoryPush(context.db, push);
    await withHistoryLock(target.dir, "push", () => copyWorkspaceHistory(push, target), false);
  } catch (error) {
    if (isLockedError(error)) return;
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[memory-history] Unable to copy workspace ${push.workspaceId} to storage: ${message}`);
    await deferHistoryPush(context.db, push.workspaceId, message);
  }
}

async function processDuePushes(): Promise<void> {
  const context = memoryHistoryContext();
  for (const push of await listDueHistoryPushes(context.db, BATCH)) await processHistoryPush(push);
}

// Saved steps are pushed to storage as they come in, and failed pushes are retried.
export function startMemoryHistorySyncLoop(): { stop: () => Promise<void> } {
  const subscriber = redis.duplicate();
  let running: Promise<void> | null = null;
  let again = false;
  let stopping = false;
  const sync = (): void => {
    if (stopping) return;
    if (running) {
      again = true;
      return;
    }
    running = processDuePushes()
      .catch((error) => console.error("[memory-history] Sync failed", error))
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          sync();
        }
      });
  };
  subscriber.on("message", sync);
  subscriber.on("error", (error) => console.error("[memory-history] Event listener failed", error));
  void subscriber.subscribe(MEMORY_HISTORY_EVENT_CHANNEL).catch((error) => console.error("[memory-history] Unable to subscribe", error));
  const timer = setInterval(sync, RETRY_INTERVAL_MS);
  timer.unref();
  const sweep = () => void dropIdleWorkingCopies().catch((error) => console.error("[memory-history] Sweep failed", error));
  const sweepTimer = setInterval(sweep, SWEEP_INTERVAL_MS);
  sweepTimer.unref();
  sync();
  sweep();
  return {
    stop: async () => {
      stopping = true;
      clearInterval(timer);
      clearInterval(sweepTimer);
      await subscriber.unsubscribe(MEMORY_HISTORY_EVENT_CHANNEL).catch(() => undefined);
      await running;
      await subscriber.quit();
    }
  };
}
