import path from "node:path";
import { decodeAgyStepUsage, type AgyRequestUsage } from "./agy-step-usage.js";

/** Where finished model requests of one ACP session come from. Each request is returned once. */
export interface AgyRequestUsageSource {
  readNewRequests(): Promise<AgyRequestUsage[]>;
}

// A step can be listed before agy has finished recording its usage, so the last steps are read again.
const RECHECK_STEP_COUNT = 16;
const BUSY_TIMEOUT_MS = 250;
const SESSION_ID_PATTERN = /^[0-9a-zA-Z-]{8,64}$/;

type SqliteModule = typeof import("node:sqlite");

let sqliteModule: Promise<SqliteModule | null> | null = null;

// Loaded on first use so a runtime without node:sqlite keeps prompt-level usage instead of failing to start.
function loadSqlite(): Promise<SqliteModule | null> {
  sqliteModule ??= import("node:sqlite").catch(() => null);
  return sqliteModule;
}

/** The SQLite file agy keeps for one ACP session, or null when the session id is not a plain id. */
export function resolveAgyConversationDbPath(homeDir: string, acpSessionId: string): string | null {
  if (!SESSION_ID_PATTERN.test(acpSessionId)) return null;
  return path.join(homeDir, ".gemini", "antigravity-cli", "conversations", `${acpSessionId}.db`);
}

interface StepRow {
  idx: number | bigint;
  metadata: Uint8Array | null;
}

async function readStepRows(dbPath: string, afterIndex: number): Promise<StepRow[]> {
  const sqlite = await loadSqlite();
  if (!sqlite) return [];
  let database: InstanceType<SqliteModule["DatabaseSync"]> | null = null;
  try {
    database = new sqlite.DatabaseSync(dbPath, { readOnly: true, timeout: BUSY_TIMEOUT_MS });
    return database
      .prepare("SELECT idx, metadata FROM steps WHERE idx > ? ORDER BY idx")
      .all(afterIndex) as unknown as StepRow[];
  } catch {
    // The file is missing until agy writes the first step, and its format is agy's own.
    return [];
  } finally {
    database?.close();
  }
}

/**
 * Reads per-request usage from the conversation database agy writes while a prompt runs.
 * The database is opened read-only for each read, so agy stays its only writer.
 */
export function createAgyConversationUsageSource(dbPath: string): AgyRequestUsageSource {
  let highestSeenIndex = -1;
  const reported = new Set<number>();

  return {
    async readNewRequests() {
      const recheckFrom = highestSeenIndex - RECHECK_STEP_COUNT;
      const rows = await readStepRows(dbPath, recheckFrom);
      const requests: AgyRequestUsage[] = [];
      for (const row of rows) {
        const stepIndex = Number(row.idx);
        highestSeenIndex = Math.max(highestSeenIndex, stepIndex);
        if (reported.has(stepIndex) || !row.metadata) continue;
        const usage = decodeAgyStepUsage(stepIndex, row.metadata);
        if (!usage) continue;
        reported.add(stepIndex);
        requests.push(usage);
      }
      for (const stepIndex of reported) {
        if (stepIndex <= highestSeenIndex - RECHECK_STEP_COUNT) reported.delete(stepIndex);
      }
      return requests;
    }
  };
}
