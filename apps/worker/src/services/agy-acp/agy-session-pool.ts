import type { BridgeOwnedTail } from "@meowbert/run-executor/bridge/index";
import type { AgyAcpDriver } from "./agy-acp-driver.js";
import { computeAgyPrefixFingerprint } from "./agy-prefix-fingerprint.js";

const MAX_IDLE_SESSIONS = 32;

export interface PooledAgySession {
  taskId: string;
  sessionCode: string;
  credentialId: string;
  driver: AgyAcpDriver;
  agyModel: string | null;
  agyThinkingLevel: string | null;
  webSearch: boolean;
  lastInputLength: number;
  prefixFingerprint: string;
  /** What the session produced in its last response, which a follow-up prompt leaves out. */
  ownedTail: BridgeOwnedTail;
  priority?: boolean;
}

/** A parked session to continue on, or why the task has none that fits. */
export type PooledAgyTake =
  | { session: PooledAgySession; missReason: null }
  | { session: null; missReason: string };

export interface PooledAgyMatchCriteria {
  agyModel: string | null;
  agyThinkingLevel: string | null;
  webSearch: boolean;
  currentInputLength?: number;
  requestBody?: Record<string, unknown>;
  /** The account rotation leased for the next session; a session parked on another account is dropped. */
  credentialId?: string;
}

/** Closes a session the pool cannot hold on to, keeping it for a later run when it can. */
export type AgySessionKeeper = (session: PooledAgySession, expiresAtMs: number) => Promise<void>;

interface StoredIdleSession extends PooledAgySession {
  expiresAtMs: number;
  expiryTimer: NodeJS.Timeout;
}

// Why a parked session cannot serve a request, or null when it can.
function findMismatch(entry: StoredIdleSession, criteria: PooledAgyMatchCriteria, nowMs: number): string | null {
  if (nowMs >= entry.expiresAtMs) return "expired";
  if (!entry.driver.isAlive()) return "process exited";
  if (entry.agyModel !== criteria.agyModel) return "model changed";
  if (entry.agyThinkingLevel !== criteria.agyThinkingLevel) return "thinking level changed";
  if (entry.webSearch !== criteria.webSearch) return "web search setting changed";
  if (typeof criteria.currentInputLength === "number" && criteria.currentInputLength < entry.lastInputLength) {
    return "conversation is shorter than the session's";
  }
  if (
    criteria.requestBody
    && computeAgyPrefixFingerprint(criteria.requestBody, entry.lastInputLength) !== entry.prefixFingerprint
  ) {
    return "earlier conversation changed";
  }
  if (criteria.credentialId !== undefined && entry.credentialId !== criteria.credentialId) return "account changed";
  return null;
}

/**
 * Holds idle Antigravity ACP subprocesses between follow-up turns of the same task
 * until the model's configured prompt-cache TTL expires. Sends zero keepalive traffic.
 * A session closed while its cache is still warm, because the pool is full or the worker is
 * shutting down, goes to the keeper so a later run can reopen it.
 */
export class AgySessionPool {
  private readonly entries = new Map<string, StoredIdleSession>();
  private readonly pendingParks = new Map<string, Promise<void>>();
  private readonly pendingCloses = new Set<Promise<void>>();
  private keeper: AgySessionKeeper | null = null;

  setKeeper(keeper: AgySessionKeeper | null): void {
    this.keeper = keeper;
  }

  get size(): number {
    return this.entries.size;
  }

  /** Tracks an in-flight park operation so an immediate follow-up waits for the session to land. */
  trackPendingPark(taskId: string, promise: Promise<void>): void {
    const tracked = promise.catch(() => undefined).finally(() => {
      if (this.pendingParks.get(taskId) === tracked) {
        this.pendingParks.delete(taskId);
      }
    });
    this.pendingParks.set(taskId, tracked);
  }

  async waitForPendingPark(taskId: string, signal?: AbortSignal): Promise<void> {
    const pending = this.pendingParks.get(taskId);
    if (!pending) return;
    if (!signal) {
      await pending;
      return;
    }
    if (signal.aborted) return;
    await new Promise<void>((resolve) => {
      const onAbort = () => resolve();
      signal.addEventListener("abort", onAbort, { once: true });
      void pending.finally(() => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      });
    });
  }

  has(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): boolean {
    const entry = this.entries.get(taskId);
    if (!entry) return false;
    if (findMismatch(entry, criteria, nowMs) === null) return true;
    if (nowMs >= entry.expiresAtMs || !entry.driver.isAlive()) {
      this.evict(taskId);
    }
    return false;
  }

  /** The account of the task's parked session, when that session could serve the next turn. */
  peekCredentialId(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): string | null {
    return this.has(taskId, criteria, nowMs) ? this.entries.get(taskId)!.credentialId : null;
  }

  /** Evicts a parked session that does not fit `criteria` and returns why, or null if one fits. */
  evictMismatched(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): string | null {
    const entry = this.entries.get(taskId);
    if (!entry) return "none parked";
    const mismatch = findMismatch(entry, criteria, nowMs);
    if (mismatch === null) return null;
    this.evict(taskId);
    return mismatch;
  }

  take(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): PooledAgyTake {
    const entry = this.entries.get(taskId);
    if (!entry) return { session: null, missReason: "none parked" };
    const mismatch = findMismatch(entry, criteria, nowMs);
    if (mismatch !== null) {
      this.evict(taskId);
      return { session: null, missReason: mismatch };
    }
    clearTimeout(entry.expiryTimer);
    entry.driver.setOnIdleExit(null);
    this.entries.delete(taskId);
    const { expiresAtMs: _expiresAtMs, expiryTimer: _expiryTimer, priority: _priority, ...session } = entry;
    return { session, missReason: null };
  }

  park(session: PooledAgySession, ttlMs: number, nowMs = Date.now()): boolean {
    if (ttlMs <= 0 || !session.driver.isAlive()) {
      void session.driver.stop().catch(() => undefined);
      return false;
    }
    this.evict(session.taskId);
    while (this.entries.size >= MAX_IDLE_SESSIONS) {
      let evictKey: string | undefined;
      for (const [key, entry] of this.entries) {
        if (!entry.priority) {
          evictKey = key;
          break;
        }
      }
      evictKey ??= this.entries.keys().next().value;
      if (!evictKey) break;
      void this.close(evictKey, true);
    }
    const expiryTimer = setTimeout(() => this.evict(session.taskId), ttlMs);
    expiryTimer.unref?.();
    const stored: StoredIdleSession = {
      ...session,
      expiresAtMs: nowMs + ttlMs,
      expiryTimer
    };
    session.driver.setOnIdleExit(() => {
      if (this.entries.get(session.taskId) === stored) {
        this.evict(session.taskId);
      }
    });
    this.entries.set(session.taskId, stored);
    return true;
  }

  /** Stops parked sessions signed in as any account other than the one rotation is on. */
  evictOtherAccounts(credentialId: string): void {
    for (const [taskId, entry] of [...this.entries]) {
      if (entry.credentialId !== credentialId) this.evict(taskId);
    }
  }

  evict(taskId: string): void {
    void this.close(taskId, false);
  }

  private close(taskId: string, keep: boolean): Promise<void> {
    const entry = this.entries.get(taskId);
    if (!entry) return Promise.resolve();
    this.entries.delete(taskId);
    clearTimeout(entry.expiryTimer);
    entry.driver.setOnIdleExit(null);
    const stop = () => entry.driver.stop().catch(() => undefined);
    const willKeep = keep && this.keeper !== null && Date.now() < entry.expiresAtMs;
    const closing = willKeep
      ? this.keepAndStop(taskId, entry, stop)
      : stop();
    const tracked = closing.finally(() => {
      this.pendingCloses.delete(tracked);
    });
    this.pendingCloses.add(tracked);
    if (willKeep) this.trackPendingPark(taskId, tracked);
    return tracked;
  }

  private keepAndStop(taskId: string, entry: StoredIdleSession, stop: () => Promise<void>): Promise<void> {
    const { expiresAtMs, expiryTimer: _expiryTimer, ...session } = entry;
    return this.keeper!(session, expiresAtMs)
      .catch((error) => {
        console.warn("[agy-acp] Failed to keep a parked Antigravity session", {
          taskId,
          error: error instanceof Error ? error.message : String(error)
        });
      })
      .then(stop);
  }

  /** Closes every parked session for a worker shutdown, keeping those whose cache is still warm. */
  async clearAll(): Promise<void> {
    const inFlightParks = [...this.pendingParks.values()];
    if (inFlightParks.length > 0) await Promise.all(inFlightParks);
    const closing = [...this.entries.keys()].map((taskId) => this.close(taskId, true));
    await Promise.all([...closing, ...this.pendingCloses]);
    this.pendingParks.clear();
  }
}

export const agySessionPool = new AgySessionPool();
