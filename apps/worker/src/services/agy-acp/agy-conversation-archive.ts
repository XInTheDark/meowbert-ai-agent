import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { resolveAgyConversationDbPath } from "./agy-conversation-store.js";

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

// A conversation past these sizes is not kept: the next run replays into a fresh session instead.
const MAX_CONVERSATION_FILE_BYTES = 128 * 1024 * 1024;
export const MAX_CONVERSATION_ARCHIVE_BYTES = 16 * 1024 * 1024;

// agy folds its write-ahead log into the database when it exits cleanly. Reading the database
// afterwards for usage leaves an empty log behind, which holds nothing; one with content means
// the database file alone is not the whole conversation.
async function hasPendingWrites(dbPath: string): Promise<boolean> {
  const wal = await fs.stat(`${dbPath}-wal`).catch(() => null);
  return wal !== null && wal.size > 0;
}

/**
 * Reads the conversation database of a session whose agy process has exited, gzipped. Returns null
 * when there is nothing safe to keep: no file, writes agy did not fold back into it, or a
 * conversation over the size limits.
 */
export async function archiveAgyConversation(homeDir: string, acpSessionId: string): Promise<Buffer | null> {
  const dbPath = resolveAgyConversationDbPath(homeDir, acpSessionId);
  if (!dbPath || await hasPendingWrites(dbPath)) return null;
  const stats = await fs.stat(dbPath).catch(() => null);
  if (!stats || stats.size === 0 || stats.size > MAX_CONVERSATION_FILE_BYTES) return null;
  const archive = await gzipAsync(await fs.readFile(dbPath));
  return archive.byteLength <= MAX_CONVERSATION_ARCHIVE_BYTES ? archive : null;
}

/** Puts an archived conversation back where agy looks for it. Returns false when it cannot be placed. */
export async function restoreAgyConversation(homeDir: string, acpSessionId: string, archive: Buffer): Promise<boolean> {
  const dbPath = resolveAgyConversationDbPath(homeDir, acpSessionId);
  if (!dbPath) return false;
  await fs.mkdir(path.dirname(dbPath), { recursive: true, mode: 0o700 });
  await fs.writeFile(dbPath, await gunzipAsync(archive, { maxOutputLength: MAX_CONVERSATION_FILE_BYTES }), { mode: 0o600 });
  return true;
}
