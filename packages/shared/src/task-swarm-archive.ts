import { z } from "zod";
import type { TaskHistoryArchiveQueryable } from "./task-history-archive.js";

// Agent Swarm payloads kept with the task that owns them: a swarm root keeps its fork seeds (the
// largest payloads) and notes, a lane keeps its submitted result. Rows, IDs and lane state stay in
// place; only the payloads move to the archive.
export const taskSwarmArchiveSchema = z.object({
  fork_seeds: z.array(z.object({
    id: z.string().uuid(),
    envelope_json: z.unknown(),
    tools_json: z.unknown(),
    items_json: z.unknown()
  })),
  notes: z.array(z.object({ seq: z.string(), content: z.string() })),
  lane_results: z.array(z.object({ task_id: z.string().uuid(), result_json: z.unknown() }))
});
export type TaskSwarmArchive = z.infer<typeof taskSwarmArchiveSchema>;

export async function loadTaskSwarmArchive(client: TaskHistoryArchiveQueryable, taskId: string): Promise<TaskSwarmArchive> {
  const [seeds, notes, lanes] = await Promise.all([
    client.query<TaskSwarmArchive["fork_seeds"][number]>(
      "SELECT id, envelope_json, tools_json, items_json FROM task_swarm_fork_seeds WHERE swarm_task_id = $1 ORDER BY id", [taskId]),
    client.query<TaskSwarmArchive["notes"][number]>(
      "SELECT seq::text AS seq, content FROM task_swarm_notes WHERE swarm_task_id = $1 ORDER BY task_swarm_notes.seq", [taskId]),
    client.query<TaskSwarmArchive["lane_results"][number]>(
      "SELECT task_id, result_json FROM task_swarm_lanes WHERE task_id = $1 AND result_json IS NOT NULL", [taskId])
  ]);
  return { fork_seeds: seeds.rows, notes: notes.rows, lane_results: lanes.rows };
}

export async function stubTaskSwarmArchive(client: TaskHistoryArchiveQueryable, taskId: string): Promise<void> {
  await client.query(
    `UPDATE task_swarm_fork_seeds SET envelope_json = '{}'::jsonb, tools_json = '{}'::jsonb, items_json = '[]'::jsonb
      WHERE swarm_task_id = $1`,
    [taskId]
  );
  await client.query("UPDATE task_swarm_notes SET content = '' WHERE swarm_task_id = $1", [taskId]);
  await client.query("UPDATE task_swarm_lanes SET result_json = '{}'::jsonb WHERE task_id = $1 AND result_json IS NOT NULL", [taskId]);
}

export async function restoreTaskSwarmArchive(client: TaskHistoryArchiveQueryable, archive?: TaskSwarmArchive): Promise<void> {
  if (!archive) return;
  if (archive.fork_seeds.length > 0) {
    await client.query(
      `UPDATE task_swarm_fork_seeds AS target
          SET envelope_json = src.envelope_json::jsonb,
              tools_json = src.tools_json::jsonb,
              items_json = src.items_json::jsonb
         FROM unnest($1::uuid[], $2::text[], $3::text[], $4::text[])
           AS src(id, envelope_json, tools_json, items_json)
        WHERE target.id = src.id`,
      [
        archive.fork_seeds.map((s) => s.id),
        archive.fork_seeds.map((s) => JSON.stringify(s.envelope_json)),
        archive.fork_seeds.map((s) => JSON.stringify(s.tools_json)),
        archive.fork_seeds.map((s) => JSON.stringify(s.items_json))
      ]
    );
  }
  if (archive.notes.length > 0) {
    await client.query(
      `UPDATE task_swarm_notes AS target
          SET content = src.content
         FROM unnest($1::bigint[], $2::text[]) AS src(seq, content)
        WHERE target.seq = src.seq`,
      [archive.notes.map((n) => n.seq), archive.notes.map((n) => n.content)]
    );
  }
  if (archive.lane_results.length > 0) {
    await client.query(
      `UPDATE task_swarm_lanes AS target
          SET result_json = src.result_json::jsonb
         FROM unnest($1::uuid[], $2::text[]) AS src(task_id, result_json)
        WHERE target.task_id = src.task_id`,
      [archive.lane_results.map((l) => l.task_id), archive.lane_results.map((l) => JSON.stringify(l.result_json))]
    );
  }
}
