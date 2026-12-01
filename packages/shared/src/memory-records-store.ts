import {
  isPinnedByDefault,
  MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE,
  MemoryRecordError,
  normalizeMemoryRecordDetail,
  normalizeMemoryRecordKey,
  normalizeMemoryRecordValue,
  type MemoryRecord,
  type MemoryRecordScope,
  type MemoryRecordSource,
  type MemoryRecordStatus,
  type MemoryRecordType
} from "./memory-records.js";

// SQL for Memory records, shared by the API (edits from the Memory page) and the worker (agent
// tools). Pass a transaction client's query for writes so the lock and both rows commit together.
export type MemoryRecordsQuery = (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

// Where a record lives. A project record has a project; a task record has its project and task.
export interface MemoryRecordTarget {
  workspaceId: string;
  scope: MemoryRecordScope;
  projectId: string | null;
  taskId: string | null;
}

export interface MemoryRecordWrite {
  key: string;
  type: MemoryRecordType | null;
  value: string | null;
  // Null keeps the current setting, or the type's default for a new record.
  pinned: boolean | null;
  source: MemoryRecordSource;
  sourceDetail: string | null;
  sourceTaskId: string | null;
  sourceUserId: string | null;
  link: string | null;
}

export type MemoryRecordChange = "created" | "updated" | "unchanged";

export const MEMORY_RECORD_COLUMNS = `id, key, scope, type, value, pinned, source, source_detail, source_task_id, source_user_id, link,
  status, version, retired_reason, project_id, task_id, created_at, updated_at`;

export function toMemoryRecord(row: Record<string, unknown>): MemoryRecord {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const time = (value: unknown) => new Date(value as string | Date).toISOString();
  return {
    id: String(row.id),
    key: String(row.key),
    scope: row.scope as MemoryRecordScope,
    type: row.type as MemoryRecordType,
    value: String(row.value),
    pinned: row.pinned === true,
    source: row.source as MemoryRecordSource,
    sourceDetail: text(row.source_detail),
    sourceTaskId: text(row.source_task_id),
    sourceUserId: text(row.source_user_id),
    link: text(row.link),
    status: row.status as MemoryRecordStatus,
    version: Number(row.version),
    retiredReason: text(row.retired_reason),
    projectId: text(row.project_id),
    taskId: text(row.task_id),
    createdAt: time(row.created_at),
    updatedAt: time(row.updated_at)
  };
}

export function assertMemoryRecordTarget(target: MemoryRecordTarget): void {
  const valid = target.scope === "workspace"
    ? target.projectId === null && target.taskId === null
    : target.scope === "project"
      ? target.projectId !== null && target.taskId === null
      : target.projectId !== null && target.taskId !== null;
  if (!valid) throw new MemoryRecordError(`A ${target.scope} record needs ${target.scope === "workspace" ? "no project or task" : target.scope === "project" ? "a project" : "a project and a task"}.`);
}

const TARGET_PREDICATE = "workspace_id = $1 AND project_id IS NOT DISTINCT FROM $2 AND task_id IS NOT DISTINCT FROM $3";

function targetParams(target: MemoryRecordTarget): unknown[] {
  return [target.workspaceId, target.projectId, target.taskId];
}

// Writers of one key take turns for the rest of their transaction. A row lock alone is not enough:
// a waiting writer would find the row it waited for superseded, and two creators would both insert.
async function lockKey(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<void> {
  const name = ["memory_records", target.workspaceId, target.projectId ?? "", target.taskId ?? "", key].join(":");
  await db("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [name]);
}

async function loadActiveForUpdate(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<MemoryRecord | null> {
  await lockKey(db, target, key);
  const result = await db(
    `SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records
      WHERE ${TARGET_PREDICATE} AND key = $4 AND status = 'active'
      FOR UPDATE`,
    [...targetParams(target), key]
  );
  return result.rows[0] ? toMemoryRecord(result.rows[0]) : null;
}

// A key that was retired and set again continues its version numbers, so history stays in order.
async function nextVersion(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<number> {
  const result = await db(`SELECT COALESCE(MAX(version), 0)::int AS version FROM memory_records WHERE ${TARGET_PREDICATE} AND key = $4`, [...targetParams(target), key]);
  return Number(result.rows[0]?.version ?? 0) + 1;
}

async function assertRoomForNewRecord(db: MemoryRecordsQuery, target: MemoryRecordTarget): Promise<void> {
  const result = await db(`SELECT COUNT(*)::int AS count FROM memory_records WHERE ${TARGET_PREDICATE} AND status = 'active'`, targetParams(target));
  if (Number(result.rows[0]?.count ?? 0) >= MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE) {
    throw new MemoryRecordError(`This ${target.scope} already has ${MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE} active records. Retire ones that no longer hold, or merge related points.`);
  }
}

async function insertVersion(db: MemoryRecordsQuery, target: MemoryRecordTarget, fields: {
  key: string; type: MemoryRecordType; value: string; pinned: boolean; link: string | null; version: number; write: MemoryRecordWrite;
}): Promise<MemoryRecord> {
  const result = await db(
    `INSERT INTO memory_records
       (workspace_id, project_id, task_id, scope, key, type, value, pinned, source, source_detail, source_task_id, source_user_id, link, version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     RETURNING ${MEMORY_RECORD_COLUMNS}`,
    [...targetParams(target), target.scope, fields.key, fields.type, fields.value, fields.pinned, fields.write.source,
      normalizeMemoryRecordDetail(fields.write.sourceDetail), fields.write.sourceTaskId, fields.write.sourceUserId, fields.link, fields.version]
  );
  return toMemoryRecord(result.rows[0]!);
}

// Creates the record, or replaces its current version. A new value or type supersedes the old row so
// its history stays; pinning or relinking alone edits the current row. A null field keeps its
// current value; an empty link removes the link.
export async function setMemoryRecord(db: MemoryRecordsQuery, target: MemoryRecordTarget, write: MemoryRecordWrite): Promise<{ record: MemoryRecord; change: MemoryRecordChange }> {
  assertMemoryRecordTarget(target);
  const key = normalizeMemoryRecordKey(write.key);
  const existing = await loadActiveForUpdate(db, target, key);
  const link = write.link === null ? existing?.link ?? null : normalizeMemoryRecordDetail(write.link);
  if (!existing) {
    if (!write.type || write.value === null) throw new MemoryRecordError(`There is no record "${key}" yet, so it needs a type and a value.`);
    await assertRoomForNewRecord(db, target);
    const pinned = write.pinned ?? isPinnedByDefault(write.type);
    const version = await nextVersion(db, target, key);
    const record = await insertVersion(db, target, { key, type: write.type, value: normalizeMemoryRecordValue(write.value), pinned, link, version, write });
    return { record, change: "created" };
  }
  const type = write.type ?? existing.type;
  const value = write.value === null ? existing.value : normalizeMemoryRecordValue(write.value);
  const pinned = write.pinned ?? existing.pinned;
  if (type === existing.type && value === existing.value) {
    if (pinned === existing.pinned && link === existing.link) return { record: existing, change: "unchanged" };
    const result = await db(
      `UPDATE memory_records SET pinned = $2, link = $3, updated_at = now() WHERE id = $1 RETURNING ${MEMORY_RECORD_COLUMNS}`,
      [existing.id, pinned, link]
    );
    return { record: toMemoryRecord(result.rows[0]!), change: "updated" };
  }
  await db("UPDATE memory_records SET status = 'superseded', updated_at = now() WHERE id = $1", [existing.id]);
  const record = await insertVersion(db, target, { key, type, value, pinned, link, version: existing.version + 1, write });
  return { record, change: "updated" };
}

export async function retireMemoryRecord(db: MemoryRecordsQuery, target: MemoryRecordTarget, rawKey: string, reason: string): Promise<MemoryRecord> {
  assertMemoryRecordTarget(target);
  const key = normalizeMemoryRecordKey(rawKey);
  const trimmed = reason.trim();
  if (!trimmed) throw new MemoryRecordError("Say why the record no longer holds.");
  const existing = await loadActiveForUpdate(db, target, key);
  if (!existing) throw new MemoryRecordError(`There is no active ${target.scope} record "${key}".`);
  const result = await db(
    `UPDATE memory_records SET status = 'retired', retired_reason = $2, updated_at = now() WHERE id = $1 RETURNING ${MEMORY_RECORD_COLUMNS}`,
    [existing.id, normalizeMemoryRecordDetail(trimmed)]
  );
  return toMemoryRecord(result.rows[0]!);
}

// The records a run in this task can see: the workspace's, its project's and its own.
export interface MemoryRecordVisibility {
  workspaceId: string;
  projectId: string | null;
  taskId: string | null;
}

export const VISIBLE_RECORDS_PREDICATE = `workspace_id = $1 AND (
  scope = 'workspace'
  OR (scope = 'project' AND project_id = $2)
  OR (scope = 'task' AND task_id = $3)
)`;

export function visibilityParams(visibility: MemoryRecordVisibility): unknown[] {
  return [visibility.workspaceId, visibility.projectId, visibility.taskId];
}

export async function listPinnedMemoryRecords(db: MemoryRecordsQuery, visibility: MemoryRecordVisibility): Promise<MemoryRecord[]> {
  const result = await db(
    `SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records
      WHERE ${VISIBLE_RECORDS_PREDICATE} AND status = 'active' AND pinned
      ORDER BY key`,
    visibilityParams(visibility)
  );
  return result.rows.map(toMemoryRecord);
}
