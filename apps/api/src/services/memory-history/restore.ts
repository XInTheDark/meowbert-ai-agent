import type { PoolClient } from "pg";
import { MemoryRecordError, type MemoryRecordsQuery } from "@meowbert/shared";
import {
  applyRestoredFiles,
  applyRestoredRecords,
  planRestore,
  readHistoryStep,
  saveMemoryHistoryLocked,
  withHistoryLock,
  type MemoryHistoryStep,
  type MemoryHistoryTarget,
  type MemoryRestorePlan,
  type RestoreChanges
} from "@meowbert/shared/memory-history";
import { withMemoryWriteLock } from "@meowbert/shared/memory-write-lock";
import { query, withTransaction } from "../../lib/db.js";
import { memoryHistoryContext, memoryHistoryError } from "./context.js";
import { openMemoryHistory } from "./working-copy.js";
import { announceMemoryHistory } from "./announce.js";

// Restoring undoes one step and everything after it: the target is the step before it.
export interface RestoreRequest {
  stepId: string;
  projectId: string | null;
  userId: string;
}

interface PreparedRestore {
  target: MemoryHistoryTarget;
  step: MemoryHistoryStep;
  toStep: string;
  changes: RestoreChanges;
}

// Saves the current state (so it can be restored again) and works out what restoring changes.
async function prepare(target: MemoryHistoryTarget, request: RestoreRequest): Promise<PreparedRestore> {
  const context = memoryHistoryContext();
  const detail = await readHistoryStep(target.repo, request.stepId, request.projectId);
  if (!detail?.step.parentId) throw memoryHistoryError("There is nothing earlier to restore to.", detail ? 400 : 404);
  await saveMemoryHistoryLocked({ db: context.db, target, meta: { source: "outside", title: "Other changes", userId: request.userId } });
  const changes = await planRestore({
    db: context.db, repo: target.repo, workspaceId: target.workspaceId,
    target: detail.step.parentId, projectId: request.projectId
  });
  return { target, step: detail.step, toStep: detail.step.parentId, changes };
}

async function countRunningTasks(workspaceId: string, projectId: string | null): Promise<number> {
  const result = await query<{ count: number }>(
    `SELECT COUNT(*)::int AS count FROM tasks
      WHERE workspace_id = $1 AND ($2::uuid IS NULL OR environment_id = $2) AND status IN ('starting', 'running')`,
    [workspaceId, projectId]
  );
  return result.rows[0]?.count ?? 0;
}

export async function previewMemoryRestore(workspaceId: string, request: RestoreRequest): Promise<MemoryRestorePlan> {
  const target = await openMemoryHistory(workspaceId);
  const { changes } = await withHistoryLock(target.dir, "repo", () => prepare(target, request));
  announceMemoryHistory(workspaceId);
  return { ...changes, runningTasks: await countRunningTasks(workspaceId, request.projectId) };
}

function whenBusy(error: NodeJS.ErrnoException): never {
  if (error.code === "ELOCKED") throw memoryHistoryError("A task is editing Memory right now. Try again in a moment.", 409);
  throw error;
}

const clientQuery = (client: PoolClient): MemoryRecordsQuery => (sql, params) => client.query<Record<string, unknown>>(sql, params);

async function apply(prepared: PreparedRestore): Promise<void> {
  const { target, changes, toStep } = prepared;
  if (target.workspaceRoot && changes.files.length > 0) {
    await withMemoryWriteLock(target.workspaceRoot, () => applyRestoredFiles(target.repo, toStep, changes.files)).catch(whenBusy);
  }
  try {
    await withTransaction((client) => applyRestoredRecords(clientQuery(client), target.workspaceId, changes.records));
  } catch (error) {
    if (error instanceof MemoryRecordError) throw memoryHistoryError(error.message);
    throw error;
  }
}

export async function restoreMemory(workspaceId: string, request: RestoreRequest): Promise<MemoryRestorePlan> {
  const target = await openMemoryHistory(workspaceId);
  const changes = await withHistoryLock(target.dir, "repo", async () => {
    const prepared = await prepare(target, request);
    await apply(prepared);
    await saveMemoryHistoryLocked({
      db: memoryHistoryContext().db,
      target,
      meta: { source: "restore", title: `Restored to before “${prepared.step.title}”`, userId: request.userId, projectId: request.projectId }
    });
    return prepared.changes;
  });
  announceMemoryHistory(workspaceId);
  return { ...changes, runningTasks: await countRunningTasks(workspaceId, request.projectId) };
}
