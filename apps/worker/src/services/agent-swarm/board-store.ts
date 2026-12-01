import type { PoolClient } from "pg";
import type { SwarmBoardChange, SwarmBoardItem, SwarmBoardStatus } from "@meowbert/run-executor/agent-swarm/board-types";
import { withTransaction } from "../../lib/db.js";
import { namedBoardOwners, planBoardChanges } from "./board-plan.js";
import { ACTIVE_LANE_STATUSES, type SwarmQueryable } from "./lane-store.js";

interface BoardRow {
  item_number: number;
  title: string;
  status: SwarmBoardStatus;
  owner_task_id: string | null;
  owner_title: string | null;
  owner_status: string | null;
  detail: string | null;
  outputs: string | null;
  updated_at: Date | string;
}

function toBoardItem(row: BoardRow, swarmTaskId: string): SwarmBoardItem {
  const ownerKind = row.owner_task_id === null ? null : row.owner_task_id === swarmTaskId ? "leader" : "lane";
  return {
    item: row.item_number,
    title: row.title,
    status: row.status,
    owner_id: row.owner_task_id,
    owner_kind: ownerKind,
    owner_title: ownerKind === "leader" ? "Leader" : row.owner_title,
    owner_active: ownerKind === "leader"
      || (ownerKind === "lane" && (ACTIVE_LANE_STATUSES as readonly string[]).includes(row.owner_status ?? "")),
    detail: row.detail,
    outputs: row.outputs,
    updated_at: new Date(row.updated_at).toISOString()
  };
}

export async function loadBoard(client: SwarmQueryable, swarmTaskId: string): Promise<SwarmBoardItem[]> {
  const result = await client.query<BoardRow>(
    `SELECT item.item_number, item.title, item.status, item.owner_task_id, item.detail, item.outputs, item.updated_at,
            lane.title AS owner_title, lane.status AS owner_status
       FROM task_swarm_board_items item
       LEFT JOIN task_swarm_lanes lane ON lane.task_id = item.owner_task_id
      WHERE item.swarm_task_id = $1
      ORDER BY item.item_number`,
    [swarmTaskId]
  );
  return result.rows.map((row) => toBoardItem(row, swarmTaskId));
}

async function loadKnownOwners(client: PoolClient, swarmTaskId: string, named: string[]): Promise<Set<string>> {
  if (named.length === 0) return new Set([swarmTaskId]);
  const result = await client.query<{ task_id: string }>(
    // Check and diverge lanes work alone and never use the board, so only split lanes own items.
    "SELECT task_id FROM task_swarm_lanes WHERE swarm_task_id = $1 AND task_id = ANY($2::uuid[]) AND kind = 'split'",
    [swarmTaskId, named]
  );
  return new Set([swarmTaskId, ...result.rows.map((row) => row.task_id)]);
}

interface BoardChangeInput {
  swarmTaskId: string;
  callerTaskId: string;
  changes: SwarmBoardChange[];
}

// Locks the swarm so concurrent callers number new items one after another.
export async function changeBoard(input: BoardChangeInput): Promise<SwarmBoardItem[]> {
  return withTransaction(async (client) => {
    await client.query("SELECT task_id FROM task_swarms WHERE task_id = $1 FOR UPDATE", [input.swarmTaskId]);
    return applyBoardChangesInTx(client, input);
  });
}

// Gives new lanes their items while they are created, so no lane runs before its items are its own.
// The caller holds the swarm lock.
export async function assignBoardItemsInTx(client: PoolClient, input: {
  swarmTaskId: string;
  callerTaskId: string;
  assignments: Array<{ item: number; owner: string }>;
}): Promise<void> {
  if (input.assignments.length === 0) return;
  await applyBoardChangesInTx(client, {
    swarmTaskId: input.swarmTaskId,
    callerTaskId: input.callerTaskId,
    changes: input.assignments.map(({ item, owner }) => ({ item, owner, status: "doing", title: null, detail: null, outputs: null }))
  });
}

async function applyBoardChangesInTx(client: PoolClient, input: BoardChangeInput): Promise<SwarmBoardItem[]> {
  const current = await loadBoard(client, input.swarmTaskId);
  const writes = planBoardChanges({
    current,
    changes: input.changes,
    callerTaskId: input.callerTaskId,
    knownOwners: await loadKnownOwners(client, input.swarmTaskId, namedBoardOwners(input.changes))
  });
  for (const write of writes) {
    await client.query(
      `INSERT INTO task_swarm_board_items
         (swarm_task_id, item_number, title, status, owner_task_id, detail, outputs, created_by_task_id, updated_by_task_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
       ON CONFLICT (swarm_task_id, item_number) DO UPDATE
          SET title = EXCLUDED.title, status = EXCLUDED.status, owner_task_id = EXCLUDED.owner_task_id,
              detail = EXCLUDED.detail, outputs = EXCLUDED.outputs,
              updated_by_task_id = EXCLUDED.updated_by_task_id, updated_at = now()`,
      [input.swarmTaskId, write.item, write.title, write.status, write.ownerTaskId, write.detail, write.outputs, input.callerTaskId]
    );
  }
  return loadBoard(client, input.swarmTaskId);
}
