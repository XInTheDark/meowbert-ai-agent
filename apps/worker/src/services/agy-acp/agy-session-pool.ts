import { createHash } from "node:crypto";
import type { AgyAcpDriver } from "./agy-acp-driver.js";

const MAX_IDLE_SESSIONS = 32;

export function computeAgyPrefixFingerprint(body: Record<string, unknown>, itemCount: number): string {
  const inputItems = Array.isArray(body.input) ? body.input : [];
  const prefix = inputItems.slice(0, Math.max(0, itemCount));
  const hash = createHash("sha256");
  hash.update(typeof body.instructions === "string" ? body.instructions : "");
  hash.update("\0");
  hash.update(JSON.stringify(prefix));
  return hash.digest("hex");
}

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
  priority?: boolean;
}

export interface PooledAgyMatchCriteria {
  agyModel: string | null;
  agyThinkingLevel: string | null;
  webSearch: boolean;
  currentInputLength?: number;
  requestBody?: Record<string, unknown>;
  /** The account rotation leased for the next session; a session parked on another account is dropped. */
  credentialId?: string;
}

interface StoredIdleSession extends PooledAgySession {
  expiresAtMs: number;
  expiryTimer: NodeJS.Timeout;
}

function matchesCriteria(entry: StoredIdleSession, criteria: PooledAgyMatchCriteria, nowMs: number): boolean {
  if (nowMs >= entry.expiresAtMs || !entry.driver.isAlive()) return false;
  if (entry.agyModel !== criteria.agyModel) return false;
  if (entry.agyThinkingLevel !== criteria.agyThinkingLevel) return false;
  if (entry.webSearch !== criteria.webSearch) return false;
  if (typeof criteria.currentInputLength === "number" && criteria.currentInputLength < entry.lastInputLength) {
    return false;
  }
  if (
    criteria.requestBody
    && computeAgyPrefixFingerprint(criteria.requestBody, entry.lastInputLength) !== entry.prefixFingerprint
  ) {
    return false;
  }
  if (criteria.credentialId !== undefined && entry.credentialId !== criteria.credentialId) return false;
  return true;
}

/**
 * Holds idle Antigravity ACP subprocesses between follow-up turns of the same task
 * until the model's configured prompt-cache TTL expires. Sends zero keepalive traffic.
 */
export class AgySessionPool {
  private readonly entries = new Map<string, StoredIdleSession>();
  private readonly pendingParks = new Map<string, Promise<void>>();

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
    if (matchesCriteria(entry, criteria, nowMs)) return true;
    if (nowMs >= entry.expiresAtMs || !entry.driver.isAlive()) {
      this.evict(taskId);
    }
    return false;
  }

  /** The account of the task's parked session, when that session could serve the next turn. */
  peekCredentialId(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): string | null {
    return this.has(taskId, criteria, nowMs) ? this.entries.get(taskId)!.credentialId : null;
  }

  take(taskId: string, criteria: PooledAgyMatchCriteria, nowMs = Date.now()): PooledAgySession | null {
    const entry = this.entries.get(taskId);
    if (!entry) return null;
    if (!matchesCriteria(entry, criteria, nowMs)) {
      this.evict(taskId);
      return null;
    }
    clearTimeout(entry.expiryTimer);
    entry.driver.setOnIdleExit(null);
    this.entries.delete(taskId);
    return {
      taskId: entry.taskId,
      sessionCode: entry.sessionCode,
      credentialId: entry.credentialId,
      driver: entry.driver,
      agyModel: entry.agyModel,
      agyThinkingLevel: entry.agyThinkingLevel,
      webSearch: entry.webSearch,
      lastInputLength: entry.lastInputLength,
      prefixFingerprint: entry.prefixFingerprint
    };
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
      this.evict(evictKey);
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
    const entry = this.entries.get(taskId);
    if (!entry) return;
    this.entries.delete(taskId);
    clearTimeout(entry.expiryTimer);
    entry.driver.setOnIdleExit(null);
    void entry.driver.stop().catch(() => undefined);
  }

  async clearAll(): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const entry of this.entries.values()) {
      clearTimeout(entry.expiryTimer);
      entry.driver.setOnIdleExit(null);
      pending.push(entry.driver.stop().catch(() => undefined));
    }
    this.entries.clear();
    this.pendingParks.clear();
    await Promise.all(pending);
  }
}

export const agySessionPool = new AgySessionPool();
