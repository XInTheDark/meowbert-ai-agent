import { parseTaskCleanupSettings, normalizeWorkspaceFileHost, workspaceFileFeatures } from "@meowbert/shared";
import {
  CLEANUP_ACTIVE_TASK_STATUSES,
  INCOGNITO_TASK_RETENTION_DAYS,
  computeCleanupCutoffIso,
  lockExpiredTaskCandidates,
  removeDeletedTaskArchives,
  removeDeletedTaskPaths
} from "@meowbert/backend-core/tasks/task-cleanup";
import { query, withTransaction } from "../../lib/db.js";
import { resolveTaskEnvironmentRoot } from "../runtime/environment-storage.js";
import { deleteTaskHistoryArchive } from "./task-history.js";
import { removeTasksScratch } from "./task-scratch.js";

const TASK_CLEANUP_INTERVAL_MS = 15 * 60 * 1000;
const TASK_CLEANUP_BATCH_SIZE_PER_ENV = 120;

interface CleanupEnabledEnvironmentRow {
  file_host?: unknown;
  id: string;
  workspace_id: string;
  root_path: string;
  json_payload: unknown;
}

interface CleanupBatchDeleteResult {
  taskIds: string[];
  workspacePaths: string[];
  archiveKeys: string[];
}

export interface TaskCleanupRunSummary {
  environmentsScanned: number;
  environmentsCleaned: number;
  tasksDeleted: number;
}

async function deleteOldTaskRows(input: {
  environmentId: string;
  cutoffIso: string;
  limit: number;
}): Promise<CleanupBatchDeleteResult> {
  return withTransaction(async (client) => {
    const candidates = await lockExpiredTaskCandidates(client, input);
    const taskIds = candidates.map((row) => row.id);
    if (taskIds.length === 0) {
      return { taskIds: [], workspacePaths: [], archiveKeys: [] };
    }

    const workspacePathsRes = await client.query<{ fs_path: string }>(
      `SELECT fs_path
         FROM task_workspaces
        WHERE task_id = ANY($1::uuid[])`,
      [taskIds]
    );

    await client.query(
      `DELETE FROM tasks
        WHERE id = ANY($1::uuid[])`,
      [taskIds]
    );

    return {
      taskIds,
      workspacePaths: workspacePathsRes.rows.map((row) => row.fs_path),
      archiveKeys: candidates.flatMap((row) => row.task_history_archive_key ? [row.task_history_archive_key] : [])
    };
  });
}

async function deleteExpiredIncognitoTaskRows(input: {
  environmentId: string;
  limit: number;
}): Promise<CleanupBatchDeleteResult> {
  return withTransaction(async (client) => {
    const candidatesRes = await client.query<{ id: string; task_history_archive_key: string | null }>(
      `SELECT t.id,
              t.task_history_archive_key
         FROM tasks t
        WHERE t.environment_id = $1
          AND t.is_incognito = true
          AND t.created_at < $2::timestamptz
          AND t.status <> ALL($3::text[])
        ORDER BY t.created_at ASC, t.id ASC
        LIMIT $4
        FOR UPDATE OF t SKIP LOCKED`,
      [input.environmentId, computeCleanupCutoffIso(INCOGNITO_TASK_RETENTION_DAYS), CLEANUP_ACTIVE_TASK_STATUSES, input.limit]
    );

    const taskIds = candidatesRes.rows.map((row) => row.id);
    if (taskIds.length === 0) {
      return { taskIds: [], workspacePaths: [], archiveKeys: [] };
    }

    const workspacePathsRes = await client.query<{ fs_path: string }>(
      `SELECT fs_path
         FROM task_workspaces
        WHERE task_id = ANY($1::uuid[])`,
      [taskIds]
    );

    await client.query(
      `DELETE FROM tasks
        WHERE id = ANY($1::uuid[])`,
      [taskIds]
    );

    return {
      taskIds,
      workspacePaths: workspacePathsRes.rows.map((row) => row.fs_path),
      archiveKeys: candidatesRes.rows.flatMap((row) => row.task_history_archive_key ? [row.task_history_archive_key] : [])
    };
  });
}

async function runEnvironmentCleanup(input: {
  environmentId: string;
  workspaceId: string;
  rootPath: string;
  expirationDays: number | null;
  fileHost?: unknown;
}): Promise<number> {
  const serverFiles = workspaceFileFeatures(normalizeWorkspaceFileHost(input.fileHost)).serverFiles;
  const deleted = input.expirationDays
    ? await deleteOldTaskRows({
        environmentId: input.environmentId,
        cutoffIso: computeCleanupCutoffIso(input.expirationDays),
        limit: TASK_CLEANUP_BATCH_SIZE_PER_ENV
      })
    : { taskIds: [], workspacePaths: [], archiveKeys: [] };
  const deletedIncognito = await deleteExpiredIncognitoTaskRows({
    environmentId: input.environmentId,
    limit: TASK_CLEANUP_BATCH_SIZE_PER_ENV
  });
  const combinedDeleted = {
    taskIds: [...deleted.taskIds, ...deletedIncognito.taskIds],
    workspacePaths: [...deleted.workspacePaths, ...deletedIncognito.workspacePaths],
    archiveKeys: [...deleted.archiveKeys, ...deletedIncognito.archiveKeys]
  };

  if (combinedDeleted.taskIds.length === 0) {
    return 0;
  }

  if (serverFiles) await removeDeletedTaskPaths({
    envRoot: await resolveTaskEnvironmentRoot({ workspaceId: input.workspaceId, environmentId: input.environmentId, rootPath: input.rootPath }),
    taskIds: combinedDeleted.taskIds,
    taskRootPaths: [],
    workspacePaths: combinedDeleted.workspacePaths
  });
  await removeTasksScratch(input.workspaceId, combinedDeleted.taskIds);
  await removeDeletedTaskArchives(combinedDeleted.archiveKeys, deleteTaskHistoryArchive);

  return combinedDeleted.taskIds.length;
}

export async function runTaskCleanupOnce(): Promise<TaskCleanupRunSummary> {
  const environmentsRes = await query<CleanupEnabledEnvironmentRow>(
    `SELECT e.id, e.workspace_id, e.root_path, e.json_payload, w.file_host
       FROM environments e JOIN workspaces w ON w.id = e.workspace_id
      ORDER BY e.updated_at DESC, e.id DESC`
  );

  let environmentsScanned = 0;
  let environmentsCleaned = 0;
  let tasksDeleted = 0;

  for (const environment of environmentsRes.rows) {
    const expirationDays = parseTaskCleanupSettings(environment.json_payload).expirationDays;
    environmentsScanned += 1;
    try {
      const deletedCount = await runEnvironmentCleanup({
        environmentId: environment.id,
        workspaceId: environment.workspace_id,
        rootPath: environment.root_path,
        fileHost: environment.file_host,
        expirationDays
      });

      if (deletedCount > 0) {
        environmentsCleaned += 1;
        tasksDeleted += deletedCount;
      }
    } catch (error) {
      console.error(`[cleanup] Failed to clean environment ${environment.id}`, error);
    }
  }

  return {
    environmentsScanned,
    environmentsCleaned,
    tasksDeleted
  };
}

export function startTaskCleanupLoop(): { stop: () => Promise<void> } {
  let stopping = false;
  let running = false;
  let interval: NodeJS.Timeout | null = null;
  let pendingRun: Promise<void> | null = null;

  const runOnce = async (): Promise<void> => {
    if (stopping || running) {
      return;
    }

    running = true;
    pendingRun = runTaskCleanupOnce()
      .then((summary) => {
        if (summary.tasksDeleted > 0) {
          console.log(
            `[cleanup] Deleted ${summary.tasksDeleted} old task(s) across ${summary.environmentsCleaned}/${summary.environmentsScanned} environment(s)`
          );
        }
      })
      .catch((error) => {
        console.error("[cleanup] Task cleanup loop failed", error);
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
  }, TASK_CLEANUP_INTERVAL_MS);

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
