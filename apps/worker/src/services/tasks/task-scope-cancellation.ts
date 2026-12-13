import { buildTaskRunQueueJobId, type TaskStatus } from "@meowbert/shared";
import type { JobType } from "bullmq";
import { withTransaction } from "../../lib/db.js";
import { taskQueue } from "../../lib/queue.js";
import { emitTaskEvent } from "../runtime/events.js";

export const ACTIVE_TASK_STATUSES: TaskStatus[] = ["queued", "starting", "running", "awaiting_input"];
const ACTIVE_TASK_STATUS_SET = new Set<string>(ACTIVE_TASK_STATUSES);
const REMOVABLE_PENDING_JOB_STATES = new Set<JobType>([
  "waiting",
  "delayed",
  "paused",
  "prioritized",
  "waiting-children"
]);

export interface ActiveScopeTask {
  id: string;
  status: string;
  time_limit_deadline_at: string | null;
}

interface OpenRunRow {
  run_id: string;
  task_id: string;
}

export interface TaskScopeCancellation {
  runningTaskIds: string[];
  cancelledTaskIds: string[];
  openRunsToRemove: OpenRunRow[];
}

type TransactionClient = Parameters<Parameters<typeof withTransaction>[0]>[0];

async function markScopeCancelled(client: TransactionClient, targetTaskIds: string[], runningTaskIds: string[]): Promise<void> {
  // Running tasks keep their status and stop at their next checkpoint; the rest end now.
  await client.query(
    `UPDATE tasks
        SET cancellation_requested = true,
            resume_after_interrupt = false,
            status = CASE WHEN id = ANY($2::uuid[]) THEN status ELSE 'cancelled' END,
            completed_at = CASE WHEN id = ANY($2::uuid[]) THEN completed_at ELSE now() END,
            updated_at = now()
      WHERE id = ANY($1::uuid[])`,
    [targetTaskIds, runningTaskIds]
  );
  await client.query(
    `UPDATE task_schedules
        SET schedule_state = 'cancelled',
            next_run_at = NULL,
            run_deadline_at = NULL,
            pending_run = false,
            cancelled_at = COALESCE(cancelled_at, now()),
            updated_at = now()
      WHERE task_id = ANY($1::uuid[])`,
    [targetTaskIds]
  );
}

async function endOpenRuns(client: TransactionClient, cancelledTaskIds: string[]): Promise<OpenRunRow[]> {
  if (cancelledTaskIds.length === 0) {
    return [];
  }
  const openRunsRes = await client.query<OpenRunRow>(
    `SELECT id AS run_id, task_id
       FROM task_runs
      WHERE task_id = ANY($1::uuid[])
        AND ended_at IS NULL
      FOR UPDATE`,
    [cancelledTaskIds]
  );
  const runIds = openRunsRes.rows.map((row) => row.run_id);
  if (runIds.length > 0) {
    // Bumping the lease epoch fences out any host that still holds one of these runs.
    await client.query(
      `UPDATE task_run_dispatches SET queue_state = 'cancelled', finished_at = now(),
         lease_epoch = lease_epoch + 1, lease_device_id = NULL, lease_holder = NULL,
         lease_api_url = NULL, lease_expires_at = NULL, updated_at = now()
       WHERE run_id = ANY($1::uuid[])`,
      [runIds]
    );
    await client.query(
      `UPDATE task_runs
          SET ended_at = now(),
              exit_reason = 'cancelled'
        WHERE id = ANY($1::uuid[])`,
      [runIds]
    );
  }
  return openRunsRes.rows;
}

/**
 * Cancels every active task in a workflow scope (the root task and its workflow children) in one
 * transaction. `shouldCancel` sees the scope's active tasks and can leave the scope alone.
 */
export async function cancelActiveTaskScope(
  rootTaskId: string,
  shouldCancel: (activeTasks: ActiveScopeTask[]) => boolean = () => true
): Promise<TaskScopeCancellation | null> {
  return withTransaction(async (client) => {
    const scopeRes = await client.query<ActiveScopeTask>(
      `SELECT id, status, time_limit_deadline_at
         FROM tasks
        WHERE id = $1
           OR workflow_parent_task_id = $1
        FOR UPDATE`,
      [rootTaskId]
    );
    const activeTasks = scopeRes.rows.filter((row) => ACTIVE_TASK_STATUS_SET.has(row.status));
    if (activeTasks.length === 0 || !shouldCancel(activeTasks)) {
      return null;
    }

    const isRunning = (row: ActiveScopeTask) => row.status === "running" || row.status === "starting";
    const runningTaskIds = activeTasks.filter(isRunning).map((row) => row.id);
    const cancelledTaskIds = activeTasks.filter((row) => !isRunning(row)).map((row) => row.id);
    await markScopeCancelled(client, activeTasks.map((row) => row.id), runningTaskIds);
    const openRunsToRemove = await endOpenRuns(client, cancelledTaskIds);
    return { runningTaskIds, cancelledTaskIds, openRunsToRemove };
  });
}

async function removePendingRunJob(taskId: string, runId: string): Promise<void> {
  const job = await taskQueue.getJob(buildTaskRunQueueJobId(taskId, runId));
  if (!job) {
    return;
  }
  const state = await job.getState();
  if (!REMOVABLE_PENDING_JOB_STATES.has(state as JobType)) {
    return;
  }
  await job.remove().catch(() => undefined);
}

async function emitScopeCancellationEvents(cancellation: TaskScopeCancellation, message: string, logPrefix: string): Promise<void> {
  const warn = (what: string, taskId: string) => (error: unknown) => {
    console.warn(`[${logPrefix}] Failed to emit ${what} for ${taskId}`, error);
  };
  for (const taskId of cancellation.runningTaskIds) {
    await emitTaskEvent(taskId, "log", { message }).catch(warn("running-task cancellation log", taskId));
  }
  for (const taskId of cancellation.cancelledTaskIds) {
    await emitTaskEvent(taskId, "status", { status: "cancelled" }).catch(warn("cancelled status", taskId));
    await emitTaskEvent(taskId, "log", { message }).catch(warn("cancellation log", taskId));
  }
}

/** After a scope's cancellation commits: drops its queued run jobs and tells clients why it stopped. */
export async function announceTaskScopeCancellation(
  cancellation: TaskScopeCancellation,
  input: { message: string; logPrefix: string }
): Promise<void> {
  await Promise.all(
    cancellation.openRunsToRemove.map((openRun) => removePendingRunJob(openRun.task_id, openRun.run_id))
  );
  await emitScopeCancellationEvents(cancellation, input.message, input.logPrefix);
}
