import type { AgentSwarmBoardItemView, AgentSwarmBoardStatus } from "@meowbert/shared";
import { query } from "../../lib/db.js";

interface BoardRow {
  item_number: number;
  title: string;
  status: AgentSwarmBoardStatus;
  owner_task_id: string | null;
  detail: string | null;
  outputs: string | null;
  updated_at: string;
}

// The swarm board for the task page, in item order. Owner titles come from the lanes the page has.
export async function loadAgentSwarmBoard(swarmTaskId: string): Promise<AgentSwarmBoardItemView[]> {
  const result = await query<BoardRow>(
    `SELECT item_number, title, status, owner_task_id, detail, outputs, updated_at
       FROM task_swarm_board_items
      WHERE swarm_task_id = $1
      ORDER BY item_number`,
    [swarmTaskId]
  );
  return result.rows.map((row) => ({
    number: row.item_number,
    title: row.title,
    status: row.status,
    ownerLaneId: row.owner_task_id !== null && row.owner_task_id !== swarmTaskId ? row.owner_task_id : null,
    ownerIsLeader: row.owner_task_id === swarmTaskId,
    detail: row.detail,
    outputs: row.outputs,
    updatedAt: new Date(row.updated_at).toISOString()
  }));
}
