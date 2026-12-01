import {
  MEMORY_RECORD_COLUMNS,
  MemoryRecordError,
  retireMemoryRecord,
  setMemoryRecord,
  toMemoryRecord,
  type MemoryRecord,
  type MemoryRecordChange,
  type MemoryRecordScope,
  type MemoryRecordTarget,
  type MemoryRecordType
} from "@meowbert/shared";
import type { PoolClient } from "pg";
import { query, withTransaction } from "../../lib/db.js";
import { isWorkspaceMemoryEnabled } from "./workspace-memory.js";

// Memory records as the Memory page edits them. Edits made here are the user's own, so their
// source is "user".
export interface MemoryRecordLocation {
  workspaceId: string;
  scope: MemoryRecordScope;
  projectId: string | null;
  taskId: string | null;
}

export interface MemoryRecordEdit {
  key: string;
  type: MemoryRecordType | null;
  value: string | null;
  pinned: boolean | null;
  link: string | null;
  sourceDetail: string | null;
}

function badRequest(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 400, exposeMessage: true });
}

async function assertMemoryEnabled(workspaceId: string): Promise<void> {
  if (!(await isWorkspaceMemoryEnabled(workspaceId))) throw badRequest("Memory is disabled for this workspace.");
}

// The project must be in the workspace and the task in the project.
async function resolveTarget(location: MemoryRecordLocation): Promise<MemoryRecordTarget> {
  const projectId = location.scope === "workspace" ? null : location.projectId;
  const taskId = location.scope === "task" ? location.taskId : null;
  if (location.scope !== "workspace" && !projectId) throw badRequest(`A ${location.scope} record needs a Project.`);
  if (location.scope === "task" && !taskId) throw badRequest("A task record needs a task.");
  if (projectId) {
    const found = await query("SELECT 1 FROM environments WHERE id = $1 AND workspace_id = $2", [projectId, location.workspaceId]);
    if ((found.rowCount ?? 0) === 0) throw badRequest("Project not found in this workspace.");
  }
  if (taskId) {
    const found = await query("SELECT 1 FROM tasks WHERE id = $1 AND environment_id = $2", [taskId, projectId]);
    if ((found.rowCount ?? 0) === 0) throw badRequest("Task not found in this Project.");
  }
  return { workspaceId: location.workspaceId, scope: location.scope, projectId, taskId };
}

function clientQuery(client: PoolClient) {
  return (sql: string, params?: unknown[]) => client.query<Record<string, unknown>>(sql, params);
}

async function inTransaction<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  try {
    return await withTransaction(run);
  } catch (error) {
    // The store's refusals (unknown key, invalid value, too many records) are meant for the user.
    if (error instanceof MemoryRecordError) throw badRequest(error.message);
    throw error;
  }
}

// The workspace's records, plus the Project's and its tasks' when a Project is chosen.
export async function listMemoryRecords(input: { workspaceId: string; projectId: string | null; includeInactive: boolean }): Promise<MemoryRecord[]> {
  await assertMemoryEnabled(input.workspaceId);
  const result = await query<Record<string, unknown>>(
    `SELECT ${MEMORY_RECORD_COLUMNS} FROM memory_records
      WHERE workspace_id = $1
        AND (scope = 'workspace' OR project_id = $2)
        ${input.includeInactive ? "" : "AND status = 'active'"}
      ORDER BY scope, key, version DESC
      LIMIT 5000`,
    [input.workspaceId, input.projectId]
  );
  return result.rows.map(toMemoryRecord);
}

export async function saveMemoryRecord(location: MemoryRecordLocation, edit: MemoryRecordEdit, userId: string): Promise<{ record: MemoryRecord; change: MemoryRecordChange }> {
  await assertMemoryEnabled(location.workspaceId);
  const target = await resolveTarget(location);
  return inTransaction((client) => setMemoryRecord(clientQuery(client), target, {
    key: edit.key,
    type: edit.type,
    value: edit.value,
    pinned: edit.pinned,
    source: "user",
    sourceDetail: edit.sourceDetail,
    sourceTaskId: null,
    sourceUserId: userId,
    link: edit.link
  }));
}

export async function retireMemoryRecordByUser(location: MemoryRecordLocation, key: string, reason: string): Promise<MemoryRecord> {
  await assertMemoryEnabled(location.workspaceId);
  const target = await resolveTarget(location);
  return inTransaction((client) => retireMemoryRecord(clientQuery(client), target, key, reason));
}
