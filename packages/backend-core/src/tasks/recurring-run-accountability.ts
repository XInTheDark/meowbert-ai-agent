import type { QueryFn } from "../db.js";

export type RecurringRunAccountability =
  | { kind: "not_recurring" }
  | { kind: "no_accountable_user" }
  | { kind: "accountable"; userId: string };

/**
 * Finds who a recurring task's runs are billed to: the schedule's creator, else the task's initiator.
 * With `lock`, the schedule and task rows stay locked for the rest of the transaction.
 */
export async function loadRecurringRunAccountability(
  client: { query: QueryFn },
  taskId: string,
  options: { lock: boolean }
): Promise<RecurringRunAccountability> {
  const accountabilityRes = await client.query<{ created_by_user_id: string | null; initiator_user_id: string | null }>(
    `SELECT ts.created_by_user_id,
            t.initiator_user_id
       FROM task_schedules ts
       JOIN tasks t ON t.id = ts.task_id
      WHERE ts.task_id = $1${options.lock ? "\n      FOR UPDATE" : ""}`,
    [taskId]
  );
  const row = accountabilityRes.rows[0];
  if (!row) {
    return { kind: "not_recurring" };
  }
  const userId = row.created_by_user_id ?? row.initiator_user_id;
  return userId ? { kind: "accountable", userId } : { kind: "no_accountable_user" };
}
