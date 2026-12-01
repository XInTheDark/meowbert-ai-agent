import type { AgentSwarmBoardItemView } from "@meowbert/shared";
import { query } from "../../lib/db.js";

interface BoardRow {
  key: string;
  value: string;
  pinned: boolean;
  owner_task_id: string | null;
  updated_at: string;
}

// The swarm board for the task page: the swarm's active records, by key. Owner titles come from the
// lanes the page has.
export async function loadAgentSwarmBoard(swarmTaskId: string): Promise<AgentSwarmBoardItemView[]> {
  const result = await query<BoardRow>(
    `SELECT key, value, pinned, owner_task_id, updated_at
       FROM memory_records
      WHERE scope = 'swarm' AND task_id = $1 AND status = 'active'
      ORDER BY key`,
    [swarmTaskId]
  );
  return result.rows.map((row) => ({
    key: row.key,
    value: row.value,
    pinned: row.pinned,
    ownerLaneId: row.owner_task_id !== null && row.owner_task_id !== swarmTaskId ? row.owner_task_id : null,
    ownerIsLeader: row.owner_task_id === swarmTaskId,
    updatedAt: new Date(row.updated_at).toISOString()
  }));
}
