import { query } from "../../lib/db.js";

const MAX_RETRY_DELAY_SECONDS = 60 * 60;

export interface ClaimedTaskSearchSyncItem {
  taskId: string;
  // The lock time as Postgres text. A JavaScript Date keeps only milliseconds, so a claim passed
  // back as one never matches the row it came from.
  lockedAt: string;
  attempts: number;
}

// New changes go first, so a backlog of retries never delays them.
export async function claimTaskSearchSyncBatch(limit: number): Promise<ClaimedTaskSearchSyncItem[]> {
  const result = await query<{ task_id: string; locked_at: string; attempts: number }>(
    `WITH claimed AS (
        SELECT task_id
          FROM task_search_sync_queue
         WHERE queued_at <= now()
           AND (
             locked_at IS NULL
             OR locked_at < now() - interval '5 minutes'
           )
         ORDER BY (attempts > 0), queued_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED
      )
      UPDATE task_search_sync_queue q
         SET locked_at = now(),
             attempts = attempts + 1
        FROM claimed
       WHERE q.task_id = claimed.task_id
      RETURNING q.task_id, q.locked_at::text AS locked_at, q.attempts`,
    [limit]
  );

  return result.rows.map((row) => ({ taskId: row.task_id, lockedAt: row.locked_at, attempts: row.attempts }));
}

// A task changed again while it was syncing has a new lock time and stays queued.
export async function completeTaskSearchSyncItems(items: ClaimedTaskSearchSyncItem[]): Promise<void> {
  await query(
    `DELETE FROM task_search_sync_queue
      WHERE (task_id, locked_at) IN (
        SELECT task_id, locked_at
          FROM unnest($1::uuid[], $2::timestamptz[]) AS claimed(task_id, locked_at)
      )`,
    [items.map((item) => item.taskId), items.map((item) => item.lockedAt)]
  );
}

// Failed items are retried until they succeed, because dropping one leaves search stale for good.
export async function retryTaskSearchSyncItemsLater(items: ClaimedTaskSearchSyncItem[], error: unknown): Promise<void> {
  const message = error instanceof Error ? error.message : String(error);
  await query(
    `UPDATE task_search_sync_queue
        SET locked_at = NULL,
            last_error = $2,
            queued_at = now() + make_interval(secs => LEAST($3::int, POWER(2, LEAST(attempts, 20))::int))
      WHERE (task_id, locked_at) IN (
        SELECT task_id, locked_at
          FROM unnest($1::uuid[], $4::timestamptz[]) AS claimed(task_id, locked_at)
      )`,
    [items.map((item) => item.taskId), message.slice(0, 2000), MAX_RETRY_DELAY_SECONDS, items.map((item) => item.lockedAt)]
  );
}
