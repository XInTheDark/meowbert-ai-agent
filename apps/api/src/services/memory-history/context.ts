import { resolveMemoryHistoryDataDir, resolveMemoryHistoryTarget, type MemoryHistoryContext, type MemoryHistoryTarget } from "@meowbert/shared/memory-history";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";

export function memoryHistoryContext(): MemoryHistoryContext {
  return {
    db: (sql, params) => query<Record<string, unknown>>(sql, params),
    storage: config.storage,
    dataDir: resolveMemoryHistoryDataDir(config.runtime)
  };
}

export function memoryHistoryError(message: string, statusCode = 400): Error {
  return Object.assign(new Error(message), { statusCode, exposeMessage: true });
}

export async function requireMemoryHistoryTarget(workspaceId: string): Promise<MemoryHistoryTarget> {
  const { target } = await resolveMemoryHistoryTarget(memoryHistoryContext(), workspaceId);
  if (!target) throw memoryHistoryError("Memory history is not available for this workspace.", 404);
  return target;
}
