import {
  listPinnedMemoryRecords,
  retireMemoryRecord,
  setMemoryRecord,
  type MemoryRecord,
  type MemoryRecordQueryInput,
  type MemoryRecordQueryOutput,
  type MemoryRecordRetireInput,
  type MemoryRecordScope,
  type MemoryRecordSetInput,
  type MemoryRecordSetOutput,
  type MemoryRecordTarget,
  type MemoryRecordVisibility
} from "@meowbert/shared";
import type { PoolClient } from "pg";
import { query, withTransaction } from "../../lib/db.js";
import { queryMemoryRecords } from "./query.js";

// Memory records as one run sees them. Lanes of an Agent Swarm share their swarm's task records,
// so "task" means the swarm task for a lane.
export interface RunRecordIdentity {
  workspaceId: string;
  projectId: string;
  taskId: string;
}

async function recordTaskId(taskId: string): Promise<string> {
  const lane = await query<{ swarm_task_id: string }>("SELECT swarm_task_id FROM task_swarm_lanes WHERE task_id = $1", [taskId]);
  return lane.rows[0]?.swarm_task_id ?? taskId;
}

async function visibilityFor(identity: RunRecordIdentity): Promise<MemoryRecordVisibility> {
  return { workspaceId: identity.workspaceId, projectId: identity.projectId, taskId: await recordTaskId(identity.taskId) };
}

function targetFor(visibility: MemoryRecordVisibility, scope: MemoryRecordScope): MemoryRecordTarget {
  return {
    workspaceId: visibility.workspaceId,
    scope,
    projectId: scope === "workspace" ? null : visibility.projectId,
    taskId: scope === "task" ? visibility.taskId : null
  };
}

function clientQuery(client: PoolClient) {
  return (sql: string, params?: unknown[]) => client.query<Record<string, unknown>>(sql, params);
}

export async function setRunMemoryRecord(identity: RunRecordIdentity, input: MemoryRecordSetInput): Promise<MemoryRecordSetOutput> {
  const target = targetFor(await visibilityFor(identity), input.scope);
  return withTransaction((client) => setMemoryRecord(clientQuery(client), target, {
    key: input.key,
    type: input.type,
    value: input.value,
    pinned: input.pinned,
    source: input.source,
    sourceDetail: input.sourceDetail,
    sourceTaskId: identity.taskId,
    sourceUserId: null,
    link: input.link
  }));
}

export async function retireRunMemoryRecord(identity: RunRecordIdentity, input: MemoryRecordRetireInput): Promise<MemoryRecord> {
  const target = targetFor(await visibilityFor(identity), input.scope);
  return withTransaction((client) => retireMemoryRecord(clientQuery(client), target, input.key, input.reason));
}

export async function queryRunMemoryRecords(identity: RunRecordIdentity, input: MemoryRecordQueryInput): Promise<MemoryRecordQueryOutput> {
  return queryMemoryRecords(await visibilityFor(identity), input);
}

export async function loadRunPinnedMemoryRecords(identity: RunRecordIdentity): Promise<{ pinned: MemoryRecord[]; unpinnedCount: number }> {
  return listPinnedMemoryRecords((sql, params) => query<Record<string, unknown>>(sql, params), await visibilityFor(identity));
}
