import {
  listPinnedMemoryRecords,
  MEMORY_RECORD_SCOPES,
  MemoryRecordError,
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

// Memory records as one run sees them. Task records belong to the run's own task (a lane has its
// own); swarm records belong to the Agent Swarm the task leads or is a lane of. With workspace
// Memory off, only swarm records are available.
export interface RunRecordIdentity {
  workspaceId: string;
  projectId: string;
  taskId: string;
  memoryEnabled: boolean;
}

const OWNER_NONE = "none";
const OWNER_SELF = "me";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function swarmTaskIdFor(taskId: string): Promise<string | null> {
  const result = await query<{ swarm_task_id: string | null }>(
    `SELECT COALESCE(
       (SELECT swarm_task_id FROM task_swarm_lanes WHERE task_id = $1),
       (SELECT task_id FROM task_swarms WHERE task_id = $1)
     ) AS swarm_task_id`,
    [taskId]
  );
  return result.rows[0]?.swarm_task_id ?? null;
}

async function visibilityFor(identity: RunRecordIdentity): Promise<MemoryRecordVisibility> {
  const swarmTaskId = await swarmTaskIdFor(identity.taskId);
  const scopes = MEMORY_RECORD_SCOPES.filter((scope) => scope === "swarm" ? swarmTaskId !== null : identity.memoryEnabled);
  return { workspaceId: identity.workspaceId, projectId: identity.projectId, taskId: identity.taskId, swarmTaskId, scopes };
}

function targetFor(visibility: MemoryRecordVisibility, scope: MemoryRecordScope): MemoryRecordTarget {
  if (!visibility.scopes.includes(scope)) {
    throw new MemoryRecordError(scope === "swarm"
      ? "Swarm records exist only in an Agent Swarm."
      : "Workspace Memory is off, so only swarm records are available.");
  }
  return {
    workspaceId: visibility.workspaceId,
    scope,
    projectId: scope === "workspace" ? null : visibility.projectId,
    taskId: scope === "task" ? visibility.taskId : scope === "swarm" ? visibility.swarmTaskId : null
  };
}

// "me", "none" or a lane_id of this swarm (the leader counts as one of its lanes here).
async function resolveOwner(owner: string | null, identity: RunRecordIdentity, visibility: MemoryRecordVisibility): Promise<{ taskId: string | null } | null> {
  if (owner === null) return null;
  if (owner === OWNER_NONE) return { taskId: null };
  if (owner === OWNER_SELF) return { taskId: identity.taskId };
  const laneId = owner.toLowerCase();
  if (!UUID.test(laneId)) throw new MemoryRecordError(`Owner "${owner}" is not a lane_id, "me" or "none".`);
  if (laneId === visibility.swarmTaskId) return { taskId: laneId };
  const lane = await query("SELECT 1 FROM task_swarm_lanes WHERE task_id = $1 AND swarm_task_id = $2", [laneId, visibility.swarmTaskId]);
  if ((lane.rowCount ?? 0) === 0) throw new MemoryRecordError(`Owner ${owner} is not a lane of this swarm.`);
  return { taskId: laneId };
}

function clientQuery(client: PoolClient) {
  return (sql: string, params?: unknown[]) => client.query<Record<string, unknown>>(sql, params);
}

export async function setRunMemoryRecord(identity: RunRecordIdentity, input: MemoryRecordSetInput): Promise<MemoryRecordSetOutput> {
  const visibility = await visibilityFor(identity);
  const target = targetFor(visibility, input.scope);
  const owner = await resolveOwner(input.owner, identity, visibility);
  return withTransaction((client) => setMemoryRecord(clientQuery(client), target, {
    key: input.key,
    value: input.value,
    pinned: input.pinned,
    source: input.source,
    link: input.link,
    owner
  }));
}

export async function retireRunMemoryRecord(identity: RunRecordIdentity, input: MemoryRecordRetireInput): Promise<MemoryRecord> {
  const target = targetFor(await visibilityFor(identity), input.scope);
  return withTransaction((client) => retireMemoryRecord(clientQuery(client), target, input.key, input.reason));
}

export async function queryRunMemoryRecords(identity: RunRecordIdentity, input: MemoryRecordQueryInput): Promise<MemoryRecordQueryOutput> {
  const visibility = await visibilityFor(identity);
  if (input.scope !== "all") targetFor(visibility, input.scope);
  return queryMemoryRecords(visibility, input);
}

// For the system prompt, which stays the same across a task's runs: swarm records change as the
// work goes, so they reach the leader through its turn notes instead.
export async function loadRunPinnedMemoryRecords(identity: RunRecordIdentity): Promise<{ pinned: MemoryRecord[] }> {
  const visibility = await visibilityFor(identity);
  const scopes = visibility.scopes.filter((scope) => scope !== "swarm");
  if (scopes.length === 0) return { pinned: [] };
  return { pinned: await listPinnedMemoryRecords((sql, params) => query<Record<string, unknown>>(sql, params), { ...visibility, scopes }) };
}
