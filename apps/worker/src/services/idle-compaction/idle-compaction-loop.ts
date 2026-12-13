import { listenToPgChannel } from "../../lib/pg-listen.js";
import { createMasterCheckScheduler } from "../project-master/master-check-scheduler.js";
import { listRecentlyIdleTasks } from "./idle-task.js";
import { advanceCachebeat } from "../cachebeat/cachebeat.js";
import { compactIdleTaskIfDue } from "./idle-compaction.js";

// One check of an idle task: keep its prompt cache warm while cachebeat applies, then compact it
// while the cache is still warm. Returns the delay until the next check, or null when done.
async function checkIdleTask(taskId: string): Promise<number | null> {
  const cachebeat = await advanceCachebeat(taskId);
  if (cachebeat.kind === "beating") return cachebeat.checkInMs;
  const outcome = await compactIdleTaskIfDue(taskId, cachebeat.kind === "finished" ? cachebeat.cacheReadAtMs : null);
  return outcome.kind === "due_later" ? outcome.delayMs : null;
}

const IDLE_CHANNEL = "task_idle";
// Notifications set each task's timer. The sweep only catches up after a restart or a dropped connection.
const SAFETY_SWEEP_MS = 10 * 60_000;
const SWEEP_BATCH_SIZE = 200;

// Looks after a task once it goes idle: cachebeat keeps its prompt cache warm, then idle compaction
// compacts its context, timed so the compaction still reads that cache.
export function startIdleCompactionLoop(): { stop: () => Promise<void> } {
  const scheduler = createMasterCheckScheduler("Idle task check", checkIdleTask);

  const sweep = async () => {
    try {
      const taskIds = await listRecentlyIdleTasks(SWEEP_BATCH_SIZE);
      for (const taskId of taskIds) await scheduler.check(taskId);
    } catch (error) {
      console.error("Idle compaction sweep failed", error);
    }
  };

  const listener = listenToPgChannel({
    channel: IDLE_CHANNEL,
    onNotification: (payload) => {
      if (payload) void scheduler.check(payload);
    },
    onReconnect: () => void sweep()
  });
  const sweepTimer = setInterval(() => void sweep(), SAFETY_SWEEP_MS);
  sweepTimer.unref();
  void sweep();

  return {
    stop: async () => {
      clearInterval(sweepTimer);
      await listener.stop();
      await scheduler.stop();
    }
  };
}
