import type { BridgeOwnedTail } from "@meowbert/run-executor/bridge/index";
import { query } from "../../lib/db.js";

const PRUNE_LIMIT = 500;

/** A closed ACP session that can be reopened with session/resume while its prompt cache is warm. */
export interface AgySessionSnapshot {
  taskId: string;
  credentialId: string;
  acpSessionId: string;
  agyModel: string | null;
  agyThinkingLevel: string | null;
  webSearch: boolean;
  profileRootDir: string;
  lastInputLength: number;
  prefixFingerprint: string;
  ownedTail: BridgeOwnedTail;
  conversationArchive: Buffer;
  expiresAt: Date;
}

interface SnapshotRow {
  task_id: string;
  credential_id: string;
  acp_session_id: string;
  agy_model: string | null;
  agy_thinking_level: string | null;
  web_search: boolean;
  profile_root_dir: string;
  last_input_length: number;
  prefix_fingerprint: string;
  owned_tail: unknown;
  conversation_gzip: Buffer;
  expires_at: Date;
}

function readOwnedTail(raw: unknown): BridgeOwnedTail {
  const record = (raw ?? {}) as { callIds?: unknown; hasText?: unknown };
  return {
    callIds: Array.isArray(record.callIds) ? record.callIds.filter((id): id is string => typeof id === "string") : [],
    hasText: record.hasText === true
  };
}

/** Keeps a task's closed session, replacing any earlier one for the task. */
export async function saveAgySessionSnapshot(snapshot: AgySessionSnapshot): Promise<void> {
  await query(
    `INSERT INTO antigravity_acp_sessions (
       task_id, credential_id, acp_session_id, agy_model, agy_thinking_level, web_search,
       profile_root_dir, last_input_length, prefix_fingerprint, owned_tail, conversation_gzip, expires_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
     ON CONFLICT (task_id) DO UPDATE SET
       credential_id = EXCLUDED.credential_id,
       acp_session_id = EXCLUDED.acp_session_id,
       agy_model = EXCLUDED.agy_model,
       agy_thinking_level = EXCLUDED.agy_thinking_level,
       web_search = EXCLUDED.web_search,
       profile_root_dir = EXCLUDED.profile_root_dir,
       last_input_length = EXCLUDED.last_input_length,
       prefix_fingerprint = EXCLUDED.prefix_fingerprint,
       owned_tail = EXCLUDED.owned_tail,
       conversation_gzip = EXCLUDED.conversation_gzip,
       expires_at = EXCLUDED.expires_at,
       created_at = now()`,
    [
      snapshot.taskId,
      snapshot.credentialId,
      snapshot.acpSessionId,
      snapshot.agyModel,
      snapshot.agyThinkingLevel,
      snapshot.webSearch,
      snapshot.profileRootDir,
      snapshot.lastInputLength,
      snapshot.prefixFingerprint,
      JSON.stringify(snapshot.ownedTail),
      snapshot.conversationArchive,
      snapshot.expiresAt.toISOString()
    ]
  );
}

/** Matching metadata of a kept session, loaded without its compressed conversation blob. */
export interface AgySessionSnapshotMeta {
  credentialId: string;
  agyModel: string | null;
  agyThinkingLevel: string | null;
  webSearch: boolean;
  lastInputLength: number;
  prefixFingerprint: string;
}

/** Matching metadata of the task's kept session, when it has not expired. */
export async function peekAgySessionSnapshotMeta(taskId: string): Promise<AgySessionSnapshotMeta | null> {
  const result = await query<{
    credential_id: string;
    agy_model: string | null;
    agy_thinking_level: string | null;
    web_search: boolean;
    last_input_length: number;
    prefix_fingerprint: string;
  }>(
    `SELECT credential_id, agy_model, agy_thinking_level, web_search, last_input_length, prefix_fingerprint
       FROM antigravity_acp_sessions
      WHERE task_id = $1 AND expires_at > now()`,
    [taskId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    credentialId: row.credential_id,
    agyModel: row.agy_model,
    agyThinkingLevel: row.agy_thinking_level,
    webSearch: row.web_search,
    lastInputLength: row.last_input_length,
    prefixFingerprint: row.prefix_fingerprint
  };
}

/**
 * Removes the task's kept session and returns it when it has not expired. A session is taken once:
 * whichever run takes it either resumes it or starts fresh, and both leave it out of date.
 */
export async function takeAgySessionSnapshot(taskId: string): Promise<AgySessionSnapshot | null> {
  const result = await query<SnapshotRow & { live: boolean }>(
    "DELETE FROM antigravity_acp_sessions WHERE task_id = $1 RETURNING *, (expires_at > now()) AS live",
    [taskId]
  );
  const row = result.rows[0];
  if (!row?.live) return null;
  return {
    taskId: row.task_id,
    credentialId: row.credential_id,
    acpSessionId: row.acp_session_id,
    agyModel: row.agy_model,
    agyThinkingLevel: row.agy_thinking_level,
    webSearch: row.web_search,
    profileRootDir: row.profile_root_dir,
    lastInputLength: row.last_input_length,
    prefixFingerprint: row.prefix_fingerprint,
    ownedTail: readOwnedTail(row.owned_tail),
    conversationArchive: row.conversation_gzip,
    expiresAt: row.expires_at
  };
}

export async function deleteAgySessionSnapshot(taskId: string): Promise<void> {
  await query("DELETE FROM antigravity_acp_sessions WHERE task_id = $1", [taskId]);
}

/** Deletes one bounded batch of expired sessions and returns how many went. */
export async function pruneExpiredAgySessionSnapshots(): Promise<number> {
  const result = await query(
    `DELETE FROM antigravity_acp_sessions
      WHERE task_id IN (
        SELECT task_id FROM antigravity_acp_sessions WHERE expires_at <= now() ORDER BY expires_at LIMIT $1
      )`,
    [PRUNE_LIMIT]
  );
  return result.rowCount ?? 0;
}
