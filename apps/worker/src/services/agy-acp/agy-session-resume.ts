import { computeAgyPrefixFingerprint } from "./agy-prefix-fingerprint.js";
import type { PooledAgyMatchCriteria, PooledAgySession } from "./agy-session-pool.js";
import {
  deleteAgySessionSnapshot,
  peekAgySessionSnapshotMeta,
  pruneExpiredAgySessionSnapshots,
  saveAgySessionSnapshot,
  takeAgySessionSnapshot,
  type AgySessionSnapshot,
  type AgySessionSnapshotMeta
} from "./agy-session-snapshots.js";

// A kept session is useless once its prompt cache has expired, which takes minutes, so expired
// ones are cleared on a short interval.
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;

// Keeping a session is an optimization: when the store fails, the next run replays into a fresh session.
function warn(action: string, taskId: string, error: unknown): void {
  console.warn(`[agy-acp] Failed to ${action} the kept Antigravity session`, {
    taskId,
    error: error instanceof Error ? error.message : String(error)
  });
}

/**
 * Closes a parked session the worker cannot keep open and stores what reopening it needs. The
 * session pool calls this in place of a plain stop while the session's prompt cache is still warm.
 */
export async function keepParkedAgySession(session: PooledAgySession, expiresAtMs: number): Promise<void> {
  const closed = await session.driver.stopForResume();
  if (!closed) return;
  await saveAgySessionSnapshot({
    taskId: session.taskId,
    credentialId: session.credentialId,
    acpSessionId: closed.acpSessionId,
    agyModel: session.agyModel,
    agyThinkingLevel: session.agyThinkingLevel,
    webSearch: session.webSearch,
    profileRootDir: closed.profileRootDir,
    lastInputLength: session.lastInputLength,
    prefixFingerprint: session.prefixFingerprint,
    ownedTail: session.ownedTail,
    conversationArchive: closed.conversationArchive,
    expiresAt: new Date(expiresAtMs)
  }).catch((error) => warn("store", session.taskId, error));
}

/** A kept session to reopen, or why the task has none that fits. */
export type KeptAgySessionTake =
  | { snapshot: AgySessionSnapshot; missReason: null }
  | { snapshot: null; missReason: string };

function findMismatch(snapshot: AgySessionSnapshotMeta, criteria: PooledAgyMatchCriteria): string | null {
  if (snapshot.agyModel !== criteria.agyModel) return "model changed";
  if (snapshot.agyThinkingLevel !== criteria.agyThinkingLevel) return "thinking level changed";
  if (snapshot.webSearch !== criteria.webSearch) return "web search setting changed";
  if (criteria.credentialId !== undefined && snapshot.credentialId !== criteria.credentialId) return "account changed";
  if (typeof criteria.currentInputLength === "number" && criteria.currentInputLength < snapshot.lastInputLength) {
    return "conversation is shorter than the session's";
  }
  if (
    criteria.requestBody
    && computeAgyPrefixFingerprint(criteria.requestBody, snapshot.lastInputLength) !== snapshot.prefixFingerprint
  ) {
    return "earlier conversation changed";
  }
  return null;
}

/** Takes the task's kept session out of the store. It is returned only when it fits the request. */
export async function takeKeptAgySession(taskId: string, criteria: PooledAgyMatchCriteria): Promise<KeptAgySessionTake> {
  const snapshot = await takeAgySessionSnapshot(taskId).catch((error) => {
    warn("load", taskId, error);
    return null;
  });
  if (!snapshot) return { snapshot: null, missReason: "none kept" };
  const mismatch = findMismatch(snapshot, criteria);
  return mismatch === null ? { snapshot, missReason: null } : { snapshot: null, missReason: mismatch };
}

/** True when the task has a live kept session matching the criteria. */
export async function hasKeptAgySession(taskId: string, criteria: PooledAgyMatchCriteria): Promise<boolean> {
  const meta = await peekAgySessionSnapshotMeta(taskId).catch(() => null);
  return meta !== null && findMismatch(meta, criteria) === null;
}

/** The account of the task's kept session, when that session fits the criteria. */
export async function peekKeptAgySessionCredential(
  taskId: string,
  criteria: PooledAgyMatchCriteria
): Promise<string | null> {
  const meta = await peekAgySessionSnapshotMeta(taskId).catch(() => null);
  return meta !== null && findMismatch(meta, criteria) === null ? meta.credentialId : null;
}

/** Deletes a kept session that does not fit `criteria` and returns why, or null if one fits. */
export async function discardMismatchedKeptAgySession(
  taskId: string,
  criteria: PooledAgyMatchCriteria
): Promise<string | null> {
  const meta = await peekAgySessionSnapshotMeta(taskId).catch((error) => {
    warn("load", taskId, error);
    return null;
  });
  if (!meta) return "none kept";
  const mismatch = findMismatch(meta, criteria);
  if (mismatch === null) return null;
  await discardKeptAgySession(taskId);
  return mismatch;
}

export async function discardKeptAgySession(taskId: string): Promise<void> {
  await deleteAgySessionSnapshot(taskId).catch((error) => warn("discard", taskId, error));
}

/** Deletes kept sessions whose cache lifetime has passed, for as long as the worker runs. */
export function startKeptAgySessionPruning(): { stop: () => Promise<void> } {
  let pending: Promise<void> | null = null;
  const run = () => {
    pending ??= pruneExpiredAgySessionSnapshots()
      .then(() => undefined)
      .catch((error) => console.warn("[agy-acp] Failed to prune kept Antigravity sessions", error))
      .finally(() => { pending = null; });
  };
  const timer = setInterval(run, PRUNE_INTERVAL_MS);
  timer.unref?.();
  return { stop: async () => { clearInterval(timer); await pending; } };
}
