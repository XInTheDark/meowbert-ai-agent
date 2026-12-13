import { query } from "../../lib/db.js";
import { announceTaskScopeCancellation, cancelActiveTaskScope } from "./task-scope-cancellation.js";

const TASK_TIME_LIMIT_INTERVAL_MS = 5_000;
const TASK_TIME_LIMIT_BATCH_SIZE = 100;
const TIME_LIMIT_CANCEL_MESSAGE = "Task cancelled because its time limit expired.";

interface ExpiredTaskScopeRow {
  root_task_id: string;
}

function isExpiredDeadline(rawDeadlineAt: string | null, nowMs: number): boolean {
  if (!rawDeadlineAt) {
    return false;
  }

  const deadlineAtMs = new Date(rawDeadlineAt).getTime();
  return Number.isFinite(deadlineAtMs) && deadlineAtMs <= nowMs;
}

export async function runTaskTimeLimitSweepOnce(): Promise<number> {
  const nowMs = Date.now();
  const expiredScopesRes = await query<ExpiredTaskScopeRow>(
    `SELECT DISTINCT COALESCE(workflow_parent_task_id, id) AS root_task_id
       FROM tasks
      WHERE time_limit_deadline_at IS NOT NULL
        AND time_limit_deadline_at <= now()
        AND status IN ('queued', 'starting', 'running', 'awaiting_input')
      ORDER BY root_task_id
      LIMIT $1`,
    [TASK_TIME_LIMIT_BATCH_SIZE]
  );

  let cancelledScopeCount = 0;

  for (const row of expiredScopesRes.rows) {
    const cancellation = await cancelActiveTaskScope(
      row.root_task_id,
      (activeTasks) => activeTasks.some((task) => isExpiredDeadline(task.time_limit_deadline_at, nowMs))
    );
    if (!cancellation) {
      continue;
    }

    await announceTaskScopeCancellation(cancellation, { message: TIME_LIMIT_CANCEL_MESSAGE, logPrefix: "time-limit" });
    cancelledScopeCount += 1;
  }

  return cancelledScopeCount;
}

export function startTaskTimeLimitLoop(): { stop: () => Promise<void> } {
  let stopping = false;
  let running = false;
  let interval: NodeJS.Timeout | null = null;
  let pendingRun: Promise<void> | null = null;

  const runOnce = async (): Promise<void> => {
    if (stopping || running) {
      return;
    }

    running = true;
    pendingRun = runTaskTimeLimitSweepOnce()
      .then((cancelledScopeCount) => {
        if (cancelledScopeCount > 0) {
          console.log(`[time-limit] Cancelled ${cancelledScopeCount} expired task scope(s)`);
        }
      })
      .catch((error) => {
        console.error("[time-limit] Task time-limit loop failed", error);
      })
      .finally(() => {
        running = false;
        pendingRun = null;
      });

    await pendingRun;
  };

  void runOnce();
  interval = setInterval(() => {
    void runOnce();
  }, TASK_TIME_LIMIT_INTERVAL_MS);

  return {
    stop: async (): Promise<void> => {
      stopping = true;
      if (interval) {
        clearInterval(interval);
        interval = null;
      }
      if (pendingRun) {
        await pendingRun;
      }
    }
  };
}
