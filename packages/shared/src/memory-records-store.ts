import {
  MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE,
  MemoryRecordError,
  normalizeMemoryRecordDetail,
  normalizeMemoryRecordKey,
  normalizeMemoryRecordValue,
  type MemoryRecord,
  type MemoryRecordScope,
  type MemoryRecordStatus
} from "./memory-records.js";

// SQL for Memory records, shared by the API (edits from the Memory page) and the worker (agent
// tools). Pass a transaction client's query for writes so the lock and both rows commit together.
export type MemoryRecordsQuery = (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;

// Where a record lives. A project record has a project; a task record has its project and task; a
// swarm record has its project and the swarm's task.
export interface MemoryRecordTarget {
  workspaceId: string;
  scope: MemoryRecordScope;
  projectId: string | null;
  taskId: string | null;
}

export interface MemoryRecordWrite {
  key: string;
  // Null keeps the current value; a new record needs one.
  value: string | null;
  // Null keeps the current setting; a new record needs one.
  pinned: boolean | null;
  source: string;
  // Null keeps the current link; an empty string removes it.
  link: string | null;
  // Swarm records only. Null keeps the current owner; { taskId: null } removes it.
  owner: { taskId: string | null } | null;
}

export type MemoryRecordChange = "created" | "updated" | "unchanged";

export const MEMORY_RECORD_COLUMNS = `id, key, scope, value, pinned, source, link, owner_task_id,
  status, version, retired_reason, project_id, task_id, created_at, updated_at`;

export function toMemoryRecord(row: Record<string, unknown>): MemoryRecord {
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  const time = (value: unknown) => new Date(value as string | Date).toISOString();
  return {
    id: String(row.id),
    key: String(row.key),
    scope: row.scope as MemoryRecordScope,
    value: String(row.value),
    pinned: row.pinned === true,
    source: String(row.source),
    link: text(row.link),
    ownerTaskId: text(row.owner_task_id),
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
  if (!valid) throw new MemoryRecordError(`A ${target.scope} record needs ${target.scope === "workspace" ? "no project or task" : target.scope === "project" ? "a project" : target.scope === "task" ? "a project and a task" : "an Agent Swarm"}.`);
}

// A swarm's records and its leader's own task records share a task id, so the scope is matched too.
const TARGET_PREDICATE = "workspace_id = $1 AND project_id IS NOT DISTINCT FROM $2 AND task_id IS NOT DISTINCT FROM $3 AND scope = $4";

function targetParams(target: MemoryRecordTarget): unknown[] {
  return [target.workspaceId, target.projectId, target.taskId, target.scope];
}

// Writers of one key take turns for the rest of their transaction. A row lock alone is not enough:
// a waiting writer would find the row it waited for superseded, and two creators would both insert.
async function lockKey(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<void> {
  const name = ["memory_records", target.workspaceId, target.scope, target.projectId ?? "", target.taskId ?? "", key].join(":");
  await db("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [name]);
}

async function loadActiveForUpdate(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<MemoryRecord | null> {
  await lockKey(db, target, key);
  const result = await db(
    `SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records
      WHERE ${TARGET_PREDICATE} AND key = $5 AND status = 'active'
      FOR UPDATE`,
    [...targetParams(target), key]
  );
  return result.rows[0] ? toMemoryRecord(result.rows[0]) : null;
}

// A key that was retired and set again continues its version numbers, so history stays in order.
async function nextVersion(db: MemoryRecordsQuery, target: MemoryRecordTarget, key: string): Promise<number> {
  const result = await db(`SELECT COALESCE(MAX(version), 0)::int AS version FROM memory_records WHERE ${TARGET_PREDICATE} AND key = $5`, [...targetParams(target), key]);
  return Number(result.rows[0]?.version ?? 0) + 1;
}

async function assertRoomForNewRecord(db: MemoryRecordsQuery, target: MemoryRecordTarget): Promise<void> {
  const result = await db(`SELECT COUNT(*)::int AS count FROM memory_records WHERE ${TARGET_PREDICATE} AND status = 'active'`, targetParams(target));
  if (Number(result.rows[0]?.count ?? 0) >= MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE) {
    throw new MemoryRecordError(`This ${target.scope} already has ${MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE} active records. Retire ones that no longer hold, or merge related points.`);
  }
}

async function insertVersion(db: MemoryRecordsQuery, target: MemoryRecordTarget, fields: {
  key: string; value: string; pinned: boolean; source: string; link: string | null; ownerTaskId: string | null; version: number;
}): Promise<MemoryRecord> {
  const result = await db(
    `INSERT INTO memory_records (workspace_id, project_id, task_id, scope, key, value, pinned, source, link, owner_task_id, version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     RETURNING ${MEMORY_RECORD_COLUMNS}`,
    [...targetParams(target), fields.key, fields.value, fields.pinned, fields.source, fields.link, fields.ownerTaskId, fields.version]
  );
  return toMemoryRecord(result.rows[0]!);
}

function normalizeSource(raw: string): string {
  const source = normalizeMemoryRecordDetail(raw);
  if (!source) throw new MemoryRecordError("Say where the point came from, such as the user, your own work or a check you ran.");
  return source;
}

// Creates the record, or replaces its current version. A new value supersedes the old row so its
// history stays; pinning, relinking or changing the owner alone edits the current row.
export async function setMemoryRecord(db: MemoryRecordsQuery, target: MemoryRecordTarget, write: MemoryRecordWrite): Promise<{ record: MemoryRecord; change: MemoryRecordChange }> {
  assertMemoryRecordTarget(target);
  if (write.owner && target.scope !== "swarm") throw new MemoryRecordError("Only swarm records have an owner.");
  const key = normalizeMemoryRecordKey(write.key);
  const source = normalizeSource(write.source);
  const existing = await loadActiveForUpdate(db, target, key);
  const link = write.link === null ? existing?.link ?? null : normalizeMemoryRecordDetail(write.link);
  const ownerTaskId = write.owner ? write.owner.taskId : existing?.ownerTaskId ?? null;
  if (!existing) {
    if (write.value === null || write.pinned === null) throw new MemoryRecordError(`There is no record "${key}" yet, so it needs a value and whether it is pinned.`);
    await assertRoomForNewRecord(db, target);
    const version = await nextVersion(db, target, key);
    const record = await insertVersion(db, target, { key, value: normalizeMemoryRecordValue(write.value), pinned: write.pinned, source, link, ownerTaskId, version });
    return { record, change: "created" };
  }
  const value = write.value === null ? existing.value : normalizeMemoryRecordValue(write.value);
  const pinned = write.pinned ?? existing.pinned;
  if (value === existing.value) {
    if (pinned === existing.pinned && link === existing.link && ownerTaskId === existing.ownerTaskId) return { record: existing, change: "unchanged" };
    const result = await db(
      `UPDATE memory_records SET pinned = $2, link = $3, owner_task_id = $4, updated_at = now() WHERE id = $1 RETURNING ${MEMORY_RECORD_COLUMNS}`,
      [existing.id, pinned, link, ownerTaskId]
    );
    return { record: toMemoryRecord(result.rows[0]!), change: "updated" };
  }
  await db("UPDATE memory_records SET status = 'superseded', updated_at = now() WHERE id = $1", [existing.id]);
  const record = await insertVersion(db, target, { key, value, pinned, source, link, ownerTaskId, version: existing.version + 1 });
  return { record, change: "updated" };
}

// Makes a lane the owner of swarm records as it is created. Keys that are not active are reported
// back so the caller can refuse the split before anything commits.
export async function assignSwarmRecordOwner(db: MemoryRecordsQuery, target: MemoryRecordTarget, keys: string[], ownerTaskId: string): Promise<string[]> {
  if (keys.length === 0) return [];
  const result = await db(
    `UPDATE memory_records SET owner_task_id = $6, updated_at = now()
      WHERE ${TARGET_PREDICATE} AND key = ANY($5::text[]) AND status = 'active'
      RETURNING key`,
    [...targetParams({ ...target, scope: "swarm" }), keys, ownerTaskId]
  );
  const assigned = new Set(result.rows.map((row) => String(row.key)));
  return keys.filter((key) => !assigned.has(key));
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

// The records a run can see: the workspace's, its project's, its task's and, in an Agent Swarm, the
// swarm's. scopes limits them further (only swarm records when workspace Memory is off).
export interface MemoryRecordVisibility {
  workspaceId: string;
  projectId: string | null;
  taskId: string | null;
  swarmTaskId: string | null;
  scopes: readonly MemoryRecordScope[];
}

export const VISIBLE_RECORDS_PREDICATE = `workspace_id = $1 AND scope = ANY($5::text[]) AND (
  scope = 'workspace'
  OR (scope = 'project' AND project_id = $2)
  OR (scope = 'task' AND task_id = $3)
  OR (scope = 'swarm' AND task_id = $4)
)`;

export function visibilityParams(visibility: MemoryRecordVisibility): unknown[] {
  return [visibility.workspaceId, visibility.projectId, visibility.taskId, visibility.swarmTaskId, [...visibility.scopes]];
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
