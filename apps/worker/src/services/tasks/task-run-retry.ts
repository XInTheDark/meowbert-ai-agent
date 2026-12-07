import { randomUUID } from "node:crypto";
import {
  buildTaskRunQueueJobId,
  parseRetryDeadlineMs,
  readRetryAfterMs,
  TASK_RETRY_WINDOW_MS,
  type TaskExecutionJob,
  type TaskRunDispatchClass,
  type TaskStatus
} from "@meowbert/shared";
import type { PoolClient } from "pg";
import { withTransaction } from "../../lib/db.js";
import { taskQueue } from "../../lib/queue.js";
import { emitTaskEvent } from "../runtime/events.js";
import { insertTaskRunDispatchWithClient } from "./task-run-dispatch.js";

const RETRY_ELIGIBLE_TASK_STATUSES: ReadonlySet<TaskStatus> = new Set([
  "queued",
  "starting",
  "running",
  "awaiting_input"
]);

const NON_RETRYABLE_ERROR_PATTERNS: readonly RegExp[] = [
  /^TASK_CANCELLED$/,
  /^RUN_TIME_LIMIT_REACHED$/,
  /^Task not found:/,
  /^Subtask not found:/,
  /^Skill not found:/,
  /^Skills are not configured\b/,
  /^BYO provider is enabled but configuration is incomplete\.$/,
  /^Google Drive could not authorize the live folder\./,
  /^The attached Google Drive folder no longer exists\b/
];

export interface TaskRunRetryPolicy {
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_TASK_RUN_RETRY_POLICY: TaskRunRetryPolicy = {
  baseDelayMs: 5_000,
  maxDelayMs: 15 * 60_000
};

export interface TaskRunRetryPlan {
  retrying: boolean;
  delayMs: number;
  cappedDelayMs: number;
  policy: TaskRunRetryPolicy;
}

interface RetryableRunRow {
  task_id: string;
  attempt_no: number;
  run_kind: TaskExecutionJob["mode"] | null;
  ended_at: string | null;
  retry_series_started_at: string;
  retry_sequence_no: number;
  max_task_run_retries: number;
  last_model_response_at?: string | null;
}

interface RetryableDispatchRow {
  dispatch_class: TaskRunDispatchClass;
  priority_actor_user_id: string | null;
  priority_actor_is_super_admin: boolean;
}

type ScheduleTaskRunRetryResult =
  | {
    status: "scheduled";
    errorMessage: string;
    retryNotice: string;
    delayMs: number;
    nextRunId: string;
    nextAttemptNo: number;
    retrySequenceNo: number;
    retrySeriesStartedAt: string;
    runMode: TaskExecutionJob["mode"];
    payload: TaskExecutionJob;
    schedulerManaged: boolean;
    queueAddError?: string;
  }
  | {
    status: "exhausted" | "non_retryable";
    errorMessage: string;
  }
  | {
    status: "noop" | "cancelled";
    errorMessage: string;
  };

function toFailureMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  const text = String(error ?? "Unknown worker error").trim();
  return text.length > 0 ? text : "Unknown worker error";
}

export function calculateTaskRunRetryDelayMs(
  retrySequenceNo: number,
  policy: TaskRunRetryPolicy = DEFAULT_TASK_RUN_RETRY_POLICY
): number {
  const safeExponent = Math.max(0, Math.min(30, retrySequenceNo - 1));
  const rawDelayMs = policy.baseDelayMs * Math.pow(2, safeExponent);
  if (!Number.isFinite(rawDelayMs)) {
    return policy.maxDelayMs;
  }

  return Math.min(rawDelayMs, policy.maxDelayMs);
}

export function planTaskRunRetry(input: {
  retrySequenceNo: number;
  maxRetries: number;
  policy?: TaskRunRetryPolicy;
  nowMs?: number;
  // When the task started failing. Retries stop one retry window later, unless Retry-After says otherwise.
  failingSinceMs?: number;
  retryAfterMs?: number | null;
  // Nothing retries past this one, Retry-After included.
  hardDeadlineAtMs?: number | null;
}): TaskRunRetryPlan {
  const policy = input.policy ?? DEFAULT_TASK_RUN_RETRY_POLICY;
  const cappedDelayMs = calculateTaskRunRetryDelayMs(input.retrySequenceNo, policy);
  const retryAfterMs = input.retryAfterMs ?? null;
  const delayMs = retryAfterMs ?? cappedDelayMs;
  const nowMs = input.nowMs ?? Date.now();
  const retryAtMs = nowMs + delayMs;
  const retryWindowEndsAtMs = (input.failingSinceMs ?? nowMs) + TASK_RETRY_WINDOW_MS;

  if (
    input.retrySequenceNo > input.maxRetries
    || (input.hardDeadlineAtMs != null && retryAtMs >= input.hardDeadlineAtMs)
    || (retryAfterMs === null && retryAtMs >= retryWindowEndsAtMs)
  ) {
    return {
      retrying: false,
      delayMs: 0,
      cappedDelayMs,
      policy
    };
  }

  return {
    retrying: true,
    delayMs,
    cappedDelayMs,
    policy
  };
}

// The first failure starts the clock, and a later model response means that outage ended.
function resolveFailingSinceMs(run: RetryableRunRow, nowMs: number): number {
  if (run.retry_sequence_no <= 1) return nowMs;
  const seriesStartedAtMs = new Date(run.retry_series_started_at).getTime();
  const lastResponseAtMs = run.last_model_response_at ? new Date(run.last_model_response_at).getTime() : 0;
  return Math.max(seriesStartedAtMs, lastResponseAtMs);
}

function isRetryableTaskRunErrorMessage(message: string): boolean {
  return !NON_RETRYABLE_ERROR_PATTERNS.some((pattern) => pattern.test(message));
}

function formatRetryDelay(delayMs: number): string {
  if (delayMs <= 0) {
    return "now";
  }

  const totalSeconds = Math.ceil(delayMs / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }

  const totalMinutes = Math.ceil(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }

  const totalHours = Math.ceil(totalMinutes / 60);
  if (totalHours < 48) {
    return `${totalHours}h`;
  }

  return `${Math.ceil(totalHours / 24)}d`;
}

export function buildTaskRunRetryNotice(input: {
  attemptNo: number;
  errorMessage: string;
  delayMs: number;
}): string {
  const errorMessage = input.errorMessage.replace(/\.+$/, "");
  if (input.delayMs <= 0) {
    return `Task run failed (attempt ${input.attemptNo}): ${errorMessage}. Retrying now.`;
  }

  return `Task run failed (attempt ${input.attemptNo}): ${errorMessage}. Retrying in ${formatRetryDelay(input.delayMs)}.`;
}

type ScheduleTaskRunRetryInput = { job: TaskExecutionJob; error: unknown };
type ScheduledTaskRunRetry = Extract<ScheduleTaskRunRetryResult, { status: "scheduled" }>;

async function endRunWithError(client: PoolClient, runId: string, errorMessage: string): Promise<void> {
  await client.query(
    `UPDATE task_runs
        SET ended_at = now(),
            exit_reason = 'error',
            error_summary = $2
      WHERE id = $1`,
    [runId, errorMessage]
  );
}

/** Locks the failed run, or returns null when it is gone, belongs to another task, or already ended. */
async function lockOpenRun(client: PoolClient, job: TaskExecutionJob): Promise<RetryableRunRow | null> {
  const runRes = await client.query<RetryableRunRow>(
    `SELECT task_id,
            attempt_no,
            run_kind,
            ended_at,
            retry_series_started_at,
            retry_sequence_no,
            COALESCE((
              SELECT max_task_run_retries
                FROM platform_settings
               WHERE id = 1
            ), 5) AS max_task_run_retries,
            (
              SELECT e.created_at
                FROM task_events e
               WHERE e.task_id = task_runs.task_id
                 AND e.type = 'context_usage'
                 AND e.payload_json->>'source' = 'actual'
               ORDER BY e.created_at DESC, e.id DESC
               LIMIT 1
            ) AS last_model_response_at
       FROM task_runs
      WHERE id = $1
      FOR UPDATE`,
    [job.runId]
  );
  const run = runRes.rows[0];
  if ((runRes.rowCount ?? 0) === 0 || run.task_id !== job.taskId || run.ended_at !== null) {
    return null;
  }
  return run;
}

/**
 * Locks the task and decides whether its run may be retried. A cancelled or interrupted task is left
 * alone; a missing task or one no longer running ends the run as an error.
 */
async function checkTaskAcceptsRetry(
  client: PoolClient,
  job: TaskExecutionJob,
  errorMessage: string
): Promise<"eligible" | "noop" | "cancelled"> {
  const taskRes = await client.query<{ status: TaskStatus; cancellation_requested: boolean; resume_after_interrupt: boolean }>(
    `SELECT status, cancellation_requested, resume_after_interrupt
       FROM tasks
      WHERE id = $1
      FOR UPDATE`,
    [job.taskId]
  );
  const task = taskRes.rows[0];
  if ((taskRes.rowCount ?? 0) > 0 && (task.cancellation_requested || task.resume_after_interrupt)) {
    return "cancelled";
  }
  if ((taskRes.rowCount ?? 0) === 0 || !RETRY_ELIGIBLE_TASK_STATUSES.has(task.status)) {
    await endRunWithError(client, job.runId, errorMessage);
    return "noop";
  }
  return "eligible";
}

/** Hands the failed run's scheduler slot to the retry run, keeping its class and priority actor. */
async function handOffRunDispatch(
  client: PoolClient,
  job: TaskExecutionJob,
  existingDispatch: RetryableDispatchRow,
  next: { runId: string; payload: TaskExecutionJob; delayMs: number }
): Promise<void> {
  await client.query(
    `UPDATE task_run_dispatches
        SET queue_state = 'finished',
            finished_at = now(),
            updated_at = now()
      WHERE run_id = $1`,
    [job.runId]
  );

  await insertTaskRunDispatchWithClient(client, {
    runId: next.runId,
    taskId: job.taskId,
    workspaceId: job.workspaceId,
    environmentId: job.environmentId,
    payload: next.payload,
    dispatchClass: existingDispatch.dispatch_class,
    priorityActorUserId: existingDispatch.priority_actor_user_id,
    priorityActorIsSuperAdmin: existingDispatch.priority_actor_is_super_admin,
    eligibleAt: next.delayMs > 0 ? new Date(Date.now() + next.delayMs) : new Date()
  });
}

/** Ends the failed run as retrying, inserts the next attempt and puts the task back in the queue. */
async function createRetryRun(
  client: PoolClient,
  job: TaskExecutionJob,
  run: RetryableRunRow,
  retry: { errorMessage: string; delayMs: number; failingSinceMs: number }
): Promise<ScheduledTaskRunRetry> {
  const { errorMessage, failingSinceMs } = retry;
  const nextAttemptRes = await client.query<{ attempt_no: number }>(
    `SELECT COALESCE(MAX(attempt_no), 0) + 1 AS attempt_no
       FROM task_runs
      WHERE task_id = $1`,
    [job.taskId]
  );
  const nextAttemptNo = nextAttemptRes.rows[0].attempt_no;
  const nextRunId = randomUUID();
  const runMode = run.run_kind ?? job.mode ?? "default";
  const retrySeriesStartedAt = new Date(failingSinceMs).toISOString();
  const nextPayload: TaskExecutionJob = {
    ...job,
    runId: nextRunId,
    mode: runMode,
    continueBranch: true,
    retryDeadlineAt: new Date(failingSinceMs + TASK_RETRY_WINDOW_MS).toISOString()
  };
  const dispatchRes = await client.query<RetryableDispatchRow>(
    `SELECT dispatch_class,
            priority_actor_user_id,
            priority_actor_is_super_admin
       FROM task_run_dispatches
      WHERE run_id = $1
      FOR UPDATE`,
    [job.runId]
  );
  const existingDispatch = dispatchRes.rows[0] ?? null;

  await client.query(
    `UPDATE task_runs
        SET ended_at = now(),
            exit_reason = 'retrying',
            error_summary = $2,
            notification_requested = false
      WHERE id = $1`,
    [job.runId, errorMessage]
  );

  await client.query(
    `INSERT INTO task_runs (
      id,
      task_id,
      attempt_no,
      run_kind,
      retry_series_started_at,
      retry_sequence_no
    )
    VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      nextRunId,
      job.taskId,
      nextAttemptNo,
      runMode,
      retrySeriesStartedAt,
      run.retry_sequence_no + 1
    ]
  );

  await client.query(
    `UPDATE tasks
        SET status = 'queued',
            updated_at = now()
      WHERE id = $1`,
    [job.taskId]
  );

  if (existingDispatch) {
    await handOffRunDispatch(client, job, existingDispatch, { runId: nextRunId, payload: nextPayload, delayMs: retry.delayMs });
  }

  return {
    status: "scheduled",
    errorMessage,
    delayMs: retry.delayMs,
    nextRunId,
    nextAttemptNo,
    retrySequenceNo: run.retry_sequence_no + 1,
    retrySeriesStartedAt,
    retryNotice: buildTaskRunRetryNotice({
      attemptNo: run.attempt_no,
      errorMessage,
      delayMs: retry.delayMs
    }),
    runMode,
    schedulerManaged: existingDispatch !== null,
    payload: nextPayload
  };
}

/** Inside one transaction: checks the failed run may be retried and, if so, creates its retry run. */
async function prepareTaskRunRetry(
  client: PoolClient,
  input: ScheduleTaskRunRetryInput,
  errorMessage: string
): Promise<ScheduleTaskRunRetryResult> {
  const run = await lockOpenRun(client, input.job);
  if (!run) {
    return { status: "noop", errorMessage };
  }

  const taskDecision = await checkTaskAcceptsRetry(client, input.job, errorMessage);
  if (taskDecision !== "eligible") {
    return { status: taskDecision, errorMessage };
  }

  const nowMs = Date.now();
  const failingSinceMs = resolveFailingSinceMs(run, nowMs);
  const retryPlan = planTaskRunRetry({
    retrySequenceNo: run.retry_sequence_no,
    maxRetries: run.max_task_run_retries,
    nowMs,
    failingSinceMs,
    retryAfterMs: readRetryAfterMs(input.error),
    hardDeadlineAtMs: parseRetryDeadlineMs(input.job.idleCompactionDeadlineAt)
  });
  if (!retryPlan.retrying) {
    return { status: "exhausted", errorMessage };
  }

  return createRetryRun(client, input.job, run, { errorMessage, delayMs: retryPlan.delayMs, failingSinceMs });
}

export async function scheduleTaskRunRetry(input: ScheduleTaskRunRetryInput): Promise<ScheduleTaskRunRetryResult> {
  const errorMessage = toFailureMessage(input.error);
  if (!isRetryableTaskRunErrorMessage(errorMessage)) {
    return {
      status: "non_retryable",
      errorMessage
    };
  }

  const prepared = await withTransaction((client) => prepareTaskRunRetry(client, input, errorMessage));

  if (prepared.status !== "scheduled") {
    return prepared;
  }

  const jobId = buildTaskRunQueueJobId(input.job.taskId, prepared.nextRunId);
  let queueAddError: string | undefined;

  if (!prepared.schedulerManaged) {
    try {
      await taskQueue.add(
        jobId,
        prepared.payload,
        {
          jobId,
          attempts: 1,
          delay: prepared.delayMs,
          removeOnComplete: 200,
          removeOnFail: 200
        }
      );
    } catch (error) {
      queueAddError = toFailureMessage(error);
      console.warn(
        `Failed to persist retry job ${jobId}; queued-task recovery will retry it automatically.`,
        error
      );
    }
  }

  await emitTaskEvent(input.job.taskId, "status", { status: "queued" });
  await emitTaskEvent(input.job.taskId, "error", {
    message: prepared.retryNotice,
    retrying: true,
    delayMs: prepared.delayMs,
    nextRunId: prepared.nextRunId,
    nextAttemptNo: prepared.nextAttemptNo,
    retrySequenceNo: prepared.retrySequenceNo,
    retrySeriesStartedAt: prepared.retrySeriesStartedAt,
    queueAddError
  });

  return queueAddError
    ? {
      ...prepared,
      queueAddError
    }
    : prepared;
}
