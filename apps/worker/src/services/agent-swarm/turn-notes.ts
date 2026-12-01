import type { PoolClient } from "pg";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { SwarmRunContext } from "./config.js";
import { listDormantLanesInTx, type DormantLane } from "./dormancy.js";
import type { SwarmLaneRow } from "./lane-store.js";

type ActiveLane = Pick<SwarmLaneRow, "task_id" | "parent_task_id" | "depth" | "kind" | "title" | "status" | "steps"> & {
  latest_notes: string[] | null;
};

const LATEST_NOTES_PER_LANE = 2;
const SUMMARY_LINE_CHARS = 160;

async function listActiveLanesInTx(client: PoolClient, swarmTaskId: string): Promise<ActiveLane[]> {
  const result = await client.query<ActiveLane>(
    `SELECT lane.task_id, lane.parent_task_id, lane.depth, lane.kind, lane.title, lane.status, lane.steps,
            (SELECT array_agg(note.content ORDER BY note.seq DESC)
               FROM (SELECT seq, content FROM task_swarm_notes
                      WHERE author_task_id = lane.task_id ORDER BY seq DESC LIMIT $2) note) AS latest_notes
       FROM task_swarm_lanes lane
      WHERE lane.swarm_task_id = $1 AND lane.status IN ('queued', 'running', 'waiting')
      ORDER BY lane.depth, lane.created_at, lane.task_id`,
    [swarmTaskId, LATEST_NOTES_PER_LANE]
  );
  return result.rows;
}

// Lanes listed under their parent, so the leader sees the tree it owns.
export function formatLaneStatus(lanes: ActiveLane[], rootTaskId: string): string[] {
  const lines: string[] = [];
  const visit = (parentTaskId: string, indent: string) => {
    for (const lane of lanes.filter((candidate) => candidate.parent_task_id === parentTaskId)) {
      const notes = (lane.latest_notes ?? []).map((note) => `"${note}"`).join("; ");
      lines.push(`${indent}- ${lane.title} (${lane.kind}, ${lane.status}, ${lane.steps} steps, lane_id ${lane.task_id})${notes ? `: ${notes}` : ""}`);
      visit(lane.task_id, `${indent}  `);
    }
  };
  visit(rootTaskId, "");
  return lines;
}

function firstLine(text: string | undefined): string {
  const line = (text ?? "").trim().split("\n")[0] ?? "";
  return line.length > SUMMARY_LINE_CHARS ? `${line.slice(0, SUMMARY_LINE_CHARS - 3)}...` : line;
}

export function formatDormantLanes(lanes: DormantLane[]): string[] {
  return lanes.map((lane) => `- ${lane.title} (${lane.kind}, ${lane.steps} steps, lane_id ${lane.task_id}): ${firstLine(lane.result_json?.summary)}`);
}

const BOARD_NOTE_MAX_CHARS = 8_000;

interface PinnedSwarmRecord {
  key: string;
  value: string;
  owner_task_id: string | null;
  owner_title: string | null;
}

async function listPinnedSwarmRecordsInTx(client: PoolClient, swarmTaskId: string): Promise<PinnedSwarmRecord[]> {
  const result = await client.query<PinnedSwarmRecord>(
    `SELECT record.key, record.value, record.owner_task_id, lane.title AS owner_title
       FROM memory_records record
       LEFT JOIN task_swarm_lanes lane ON lane.task_id = record.owner_task_id
      WHERE record.scope = 'swarm' AND record.task_id = $1 AND record.status = 'active' AND record.pinned
      ORDER BY record.key`,
    [swarmTaskId]
  );
  return result.rows;
}

// The pinned swarm records, within a budget. They change as the work goes, so they come with each
// turn rather than in the system prompt.
export function formatPinnedSwarmRecords(records: PinnedSwarmRecord[], leaderTaskId: string): string[] {
  const lines: string[] = [];
  let used = 0;
  for (const record of records) {
    const owner = record.owner_task_id === null ? "" : record.owner_task_id === leaderTaskId ? " (owner: you)"
      : ` (owner: ${record.owner_title ?? "lane"}, lane_id ${record.owner_task_id})`;
    const line = `- \`${record.key}\`: ${record.value.replace(/\s*\n\s*/g, " ")}${owner}`;
    if (used + line.length > BOARD_NOTE_MAX_CHARS) {
      lines.push(`- ${records.length - lines.length} more; read them with memory_query (scope swarm).`);
      break;
    }
    lines.push(line);
    used += line.length;
  }
  return lines;
}

export function buildTurnNotes(input: { active: string[]; dormant: string[]; board?: string[] }): string | null {
  const board = input.board ?? [];
  const blocks = [
    input.active.length > 0 ? ["[Lanes still working] Answer from this, steer or stop a lane, or start more.", ...input.active].join("\n") : null,
    input.dormant.length > 0 ? ["[Dormant lanes] These finished with their full context kept; resume one for a follow-up on its part.", ...input.dormant].join("\n") : null,
    board.length > 0 ? ["[Swarm board] The pinned swarm records.", ...board].join("\n") : null
  ].filter((block): block is string => block !== null);
  return blocks.length > 0 ? blocks.join("\n\n") : null;
}

// At the start of each user turn the leader sees its lanes (those still working, with their latest
// notes, and those it can resume) and the pinned swarm records. Appended after the user's message,
// never into the prefix.
export async function claimTurnNoteItemsInTx(client: PoolClient, leaderTaskId: string, swarm: SwarmRunContext): Promise<ResponseInputItem[]> {
  const active = await listActiveLanesInTx(client, swarm.swarmTaskId);
  const dormant = await listDormantLanesInTx(client, {
    parentTaskId: leaderTaskId,
    swarmTaskId: swarm.swarmTaskId,
    dormantLaneTurns: swarm.settings.advanced.dormantLaneTurns
  });
  const board = formatPinnedSwarmRecords(await listPinnedSwarmRecordsInTx(client, swarm.swarmTaskId), leaderTaskId);
  const notes = buildTurnNotes({ active: formatLaneStatus(active, leaderTaskId), dormant: formatDormantLanes(dormant), board });
  return notes ? [{ role: "user", content: notes }] : [];
}
