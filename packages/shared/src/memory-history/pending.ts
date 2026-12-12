import type { MemoryRecordsQuery } from "../memory-records-store.js";

// Workspaces with steps not yet pushed to storage, so a restart loses none.
export interface PendingHistoryPush {
  workspaceId: string;
  requestedAt: string;
  force: boolean;
}

export const MEMORY_HISTORY_EVENT_CHANNEL = "memory_history_pending";

export async function markHistoryPush(db: MemoryRecordsQuery, workspaceId: string, force = false): Promise<void> {
  await db(
    `INSERT INTO memory_history_pushes (workspace_id, force) VALUES ($1, $2)
     ON CONFLICT (workspace_id) DO UPDATE
       SET requested_at = now(), attempt_after = now(),
           force = memory_history_pushes.force OR EXCLUDED.force, last_error = NULL`,
    [workspaceId, force]
  );
}

export async function listDueHistoryPushes(db: MemoryRecordsQuery, limit: number): Promise<PendingHistoryPush[]> {
  const result = await db(
    `SELECT workspace_id, requested_at::text AS requested_at, force
       FROM memory_history_pushes
      WHERE attempt_after <= now()
      ORDER BY attempt_after
      LIMIT $1`,
    [limit]
  );
  return result.rows.map((row) => ({ workspaceId: String(row.workspace_id), requestedAt: String(row.requested_at), force: row.force === true }));
}

// A step saved while the copy ran keeps the row, so it is copied next.
export async function finishHistoryPush(db: MemoryRecordsQuery, push: PendingHistoryPush): Promise<void> {
  await db("DELETE FROM memory_history_pushes WHERE workspace_id = $1 AND requested_at = $2::timestamptz", [push.workspaceId, push.requestedAt]);
}

export async function deferHistoryPush(db: MemoryRecordsQuery, workspaceId: string, error: string): Promise<void> {
  await db(
    `UPDATE memory_history_pushes SET attempt_after = now() + interval '5 minutes', last_error = $2 WHERE workspace_id = $1`,
    [workspaceId, error.slice(0, 2_000)]
  );
}

export async function hasPendingHistoryPush(db: MemoryRecordsQuery, workspaceId: string): Promise<boolean> {
  const result = await db("SELECT 1 FROM memory_history_pushes WHERE workspace_id = $1", [workspaceId]);
  return result.rows.length > 0;
}

export async function dropHistoryPush(db: MemoryRecordsQuery, workspaceId: string): Promise<void> {
  await db("DELETE FROM memory_history_pushes WHERE workspace_id = $1", [workspaceId]);
}
