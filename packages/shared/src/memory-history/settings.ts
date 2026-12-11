import type { MemoryRecordsQuery } from "../memory-records-store.js";

export async function readMemoryHistoryEnabled(db: MemoryRecordsQuery): Promise<boolean> {
  const result = await db("SELECT memory_history_enabled FROM platform_settings WHERE id = 1");
  return result.rows[0]?.memory_history_enabled === true;
}

export async function setMemoryHistoryEnabled(db: MemoryRecordsQuery, enabled: boolean): Promise<void> {
  await db("UPDATE platform_settings SET memory_history_enabled = $1, updated_at = now() WHERE id = 1", [enabled]);
}
