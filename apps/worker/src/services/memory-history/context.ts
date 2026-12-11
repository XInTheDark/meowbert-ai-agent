import { resolveMemoryHistoryDataDir, type MemoryHistoryContext } from "@meowbert/shared/memory-history";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";

export function memoryHistoryContext(): MemoryHistoryContext {
  return {
    db: (sql, params) => query<Record<string, unknown>>(sql, params),
    storage: config.storage,
    dataDir: resolveMemoryHistoryDataDir(config.runtime)
  };
}
