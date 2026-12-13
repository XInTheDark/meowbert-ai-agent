import { query } from "../../lib/db.js";
import { ACTIVE_TASK_STATUSES, announceTaskScopeCancellation, cancelActiveTaskScope } from "./task-scope-cancellation.js";

const TASK_CANCELLATION_WAIT_INTERVAL_MS = 500;
const DEFAULT_TASK_CANCELLATION_WAIT_TIMEOUT_MS = 120_000;
type TaskCancellationTimeoutBehavior = "continue" | "error";

export interface WorkspaceTaskCancellationResult {
  cancelledScopeCount: number;
  runningTaskCount: number;
  cancelledTaskCount: number;
  waitTimedOut: boolean;
  remainingActiveTaskCount: number;
}

function buildEmptyWorkspaceTaskCancellationResult(): WorkspaceTaskCancellationResult {
  return {
    cancelledScopeCount: 0,
    runningTaskCount: 0,
    cancelledTaskCount: 0,
    waitTimedOut: false,
    remainingActiveTaskCount: 0
  };
}

async function listActiveTaskScopeIdsForWorkspaces(workspaceIds: string[]): Promise<string[]> {
  if (workspaceIds.length === 0) {
    return [];
  }

  const result = await query<{ root_task_id: string }>(
    `SELECT DISTINCT COALESCE(workflow_parent_task_id, id) AS root_task_id
       FROM tasks
      WHERE workspace_id = ANY($1::uuid[])
        AND status = ANY($2::text[])`,
    [workspaceIds, ACTIVE_TASK_STATUSES]
  );

  return result.rows.map((row) => row.root_task_id);
}

async function countActiveTasksForWorkspaces(workspaceIds: string[]): Promise<number> {
  if (workspaceIds.length === 0) {
    return 0;
  }

  const result = await query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
       FROM tasks
      WHERE workspace_id = ANY($1::uuid[])
        AND status = ANY($2::text[])`,
    [workspaceIds, ACTIVE_TASK_STATUSES]
  );

  return Number(result.rows[0]?.count ?? 0);
}

async function waitForNoActiveTasksForWorkspaces(input: {
  workspaceIds: string[];
  timeoutMs?: number;
}): Promise<boolean> {
  const deadlineAt = Date.now() + (input.timeoutMs ?? DEFAULT_TASK_CANCELLATION_WAIT_TIMEOUT_MS);

  while (Date.now() <= deadlineAt) {
    if ((await countActiveTasksForWorkspaces(input.workspaceIds)) === 0) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, TASK_CANCELLATION_WAIT_INTERVAL_MS));
  }

  return (await countActiveTasksForWorkspaces(input.workspaceIds)) === 0;
}

export async function ensureNoActiveTasksForWorkspaces(input: {
  workspaceIds: string[];
  cancellationMessage: string;
  timeoutMs?: number;
  timeoutBehavior?: TaskCancellationTimeoutBehavior;
}): Promise<WorkspaceTaskCancellationResult> {
  const workspaceIds = Array.from(new Set(input.workspaceIds.map((value) => value.trim()).filter((value) => value.length > 0)));
  if (workspaceIds.length === 0) {
    return buildEmptyWorkspaceTaskCancellationResult();
  }

  if ((await countActiveTasksForWorkspaces(workspaceIds)) === 0) {
    return buildEmptyWorkspaceTaskCancellationResult();
  }

  const scopeIds = await listActiveTaskScopeIdsForWorkspaces(workspaceIds);
  let cancelledScopeCount = 0;
  let runningTaskCount = 0;
  let cancelledTaskCount = 0;

  for (const scopeId of scopeIds) {
    const cancellation = await cancelActiveTaskScope(scopeId);
    if (!cancellation) {
      continue;
    }

    await announceTaskScopeCancellation(cancellation, { message: input.cancellationMessage, logPrefix: "task-cancellation" });

    cancelledScopeCount += 1;
    runningTaskCount += cancellation.runningTaskIds.length;
    cancelledTaskCount += cancellation.cancelledTaskIds.length;
  }

  const cleared = await waitForNoActiveTasksForWorkspaces({
    workspaceIds,
    timeoutMs: input.timeoutMs
  });
  const remainingActiveTaskCount = cleared ? 0 : await countActiveTasksForWorkspaces(workspaceIds);
  const waitTimedOut = remainingActiveTaskCount > 0;

  if (waitTimedOut && (input.timeoutBehavior ?? "error") !== "continue") {
    throw new Error("Timed out waiting for cancelled tasks to stop.");
  }

  return {
    cancelledScopeCount,
    runningTaskCount,
    cancelledTaskCount,
    waitTimedOut,
    remainingActiveTaskCount
  };
}
