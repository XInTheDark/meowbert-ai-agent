import fsPromises from "node:fs/promises";
import path from "node:path";
import type { QueryFn } from "../db.js";
import { isWithinPath } from "@meowbert/shared";

export const CLEANUP_TERMINAL_TASK_STATUSES = ["succeeded", "failed", "cancelled"] as const;
export const CLEANUP_ACTIVE_TASK_STATUSES = ["queued", "starting", "running"] as const;
export const INCOGNITO_TASK_RETENTION_DAYS = 1;

export interface ExpiredTaskCandidate {
  id: string;
  task_root_path: string;
  task_history_archive_key: string | null;
}

export interface TaskPathCleanupResult {
  deletedPathCount: number;
  skippedPathCount: number;
  pathErrorCount: number;
}

export function computeCleanupCutoffIso(expirationDays: number): string {
  return new Date(Date.now() - expirationDays * 24 * 60 * 60 * 1000).toISOString();
}

/** Locks the oldest finished tasks of a project that are past the cutoff and not on a live schedule. */
export async function lockExpiredTaskCandidates(
  client: { query: QueryFn },
  input: { environmentId: string; cutoffIso: string; limit: number }
): Promise<ExpiredTaskCandidate[]> {
  const candidatesRes = await client.query<ExpiredTaskCandidate>(
    `SELECT t.id,
            t.task_root_path,
            t.task_history_archive_key
       FROM tasks t
       LEFT JOIN task_schedules ts ON ts.task_id = t.id
      WHERE t.environment_id = $1
        AND t.status = ANY($2::text[])
        AND COALESCE(t.completed_at, t.updated_at, t.created_at) < $3::timestamptz
        AND (ts.task_id IS NULL OR ts.schedule_state = 'cancelled')
      ORDER BY COALESCE(t.completed_at, t.updated_at, t.created_at) ASC, t.id ASC
      LIMIT $4
      FOR UPDATE OF t SKIP LOCKED`,
    [input.environmentId, CLEANUP_TERMINAL_TASK_STATUSES, input.cutoffIso, input.limit]
  );
  return candidatesRes.rows;
}

function collectTaskRunPaths(input: {
  envRoot: string;
  taskRunsRoot: string;
  taskIds: string[];
  taskRootPaths: string[];
  workspacePaths: string[];
}): Set<string> {
  const candidatePaths = new Set<string>();
  for (const taskId of input.taskIds) {
    candidatePaths.add(path.resolve(input.taskRunsRoot, taskId));
  }
  for (const taskRootPath of input.taskRootPaths) {
    const trimmed = taskRootPath.trim();
    if (trimmed) candidatePaths.add(path.resolve(input.envRoot, trimmed));
  }
  for (const workspacePath of input.workspacePaths) {
    const trimmed = workspacePath.trim();
    if (trimmed) candidatePaths.add(path.resolve(trimmed));
  }
  return candidatePaths;
}

/**
 * Removes deleted tasks' run folders. Only paths inside the project's `.meowbert/task-runs` folder
 * are touched; anything else is counted as skipped. Failures are counted, since the rows are gone.
 */
export async function removeDeletedTaskPaths(input: {
  envRoot: string;
  taskIds: string[];
  taskRootPaths: string[];
  workspacePaths: string[];
}): Promise<TaskPathCleanupResult> {
  const envRoot = path.resolve(input.envRoot);
  const taskRunsRoot = path.resolve(envRoot, ".meowbert", "task-runs");
  const result: TaskPathCleanupResult = { deletedPathCount: 0, skippedPathCount: 0, pathErrorCount: 0 };

  for (const candidatePath of collectTaskRunPaths({ ...input, envRoot, taskRunsRoot })) {
    if (candidatePath === taskRunsRoot || !isWithinPath(taskRunsRoot, candidatePath)) {
      result.skippedPathCount += 1;
      continue;
    }
    try {
      await fsPromises.rm(candidatePath, { recursive: true, force: true });
      result.deletedPathCount += 1;
    } catch {
      result.pathErrorCount += 1;
    }
  }
  return result;
}

/** Deletes deleted tasks' cold history archives, counting failures rather than throwing. */
export async function removeDeletedTaskArchives(
  archiveKeys: string[],
  deleteArchive: (archiveKey: string) => Promise<void>
): Promise<{ deletedPathCount: number; pathErrorCount: number }> {
  const uniqueKeys = new Set(archiveKeys.map((key) => key.trim()).filter((key) => key.length > 0));
  let deletedPathCount = 0;
  let pathErrorCount = 0;
  for (const archiveKey of uniqueKeys) {
    try {
      await deleteArchive(archiveKey);
      deletedPathCount += 1;
    } catch {
      pathErrorCount += 1;
    }
  }
  return { deletedPathCount, pathErrorCount };
}
