import {
  resolveAntigravityMaxConcurrentAccounts,
  type AntigravityRotationStrategy,
  type RankedAntigravityAccount
} from "./antigravity-rotation.js";

/** Smart rotation stays on an account at least this long before it moves to another by choice. */
export const ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS = 60 * 60_000;

/** Another account must be about twice as urgent to spend before smart rotation leaves the current one. */
const SWITCH_SCORE_MARGIN = Math.log(2);

/** What is signed in on this deployment right now, as rotation leases record it. */
export interface AntigravityAccountsInUse {
  /** The account rotation last settled on. It stays current between runs. */
  currentId: string | null;
  currentSinceMs: number | null;
  /** Accounts with a running ACP session, which a new session may join. */
  sessionIds: ReadonlySet<string>;
  /** Accounts with any running agy process, quota checks included. */
  busyIds: ReadonlySet<string>;
}

export const NO_ANTIGRAVITY_ACCOUNTS_IN_USE: AntigravityAccountsInUse = {
  currentId: null,
  currentSinceMs: null,
  sessionIds: new Set(),
  busyIds: new Set()
};

export type AntigravityAccountChoice =
  | { kind: "use"; id: string; needsKickstart: boolean; becomesCurrent: boolean }
  /** Rotation is at its concurrent account limit and none of the active accounts have quota for this family. */
  | { kind: "wait"; busyIds: string[] }
  /** Every included account is out of quota for this model family. */
  | { kind: "none" };

function use(account: RankedAntigravityAccount, becomesCurrent: boolean): AntigravityAccountChoice {
  return { kind: "use", id: account.id, needsKickstart: Boolean(account.needsKickstart), becomesCurrent };
}

function pickAnyUsable(
  usable: RankedAntigravityAccount[],
  preferId: string | null,
  avoidIds: ReadonlySet<string>
): RankedAntigravityAccount {
  const preferred = usable.find((account) => account.id === preferId && !avoidIds.has(account.id));
  // An account that failed for another reason is still better than no account.
  return preferred ?? usable.find((account) => !avoidIds.has(account.id)) ?? usable[0];
}

function clearlyMoreUrgent(challenger: RankedAntigravityAccount, current: RankedAntigravityAccount): boolean {
  if (challenger.needsKickstart && !current.needsKickstart) return true;
  if (challenger.smartScore === undefined || current.smartScore === undefined) return false;
  return challenger.smartScore - current.smartScore >= SWITCH_SCORE_MARGIN;
}

/**
 * With nothing running, smart rotation keeps the current account unless it is out or nearly out of quota.
 * It moves to a better account by choice only after the minimum dwell, and only when the gain is clear,
 * so it does not switch back and forth on small changes in the quota readings.
 */
function settledAccount(usable: RankedAntigravityAccount[], inUse: AntigravityAccountsInUse, now: number) {
  const best = usable[0];
  const current = usable.find((account) => account.id === inUse.currentId);
  if (!current || current === best) return best;
  if (current.availability === "low" && best.availability !== "low") return best;
  const settledForMs = inUse.currentSinceMs === null ? Number.POSITIVE_INFINITY : now - inUse.currentSinceMs;
  if (settledForMs < ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS) return current;
  return clearlyMoreUrgent(best, current) ? best : current;
}

function pickPreferredWarmAccount(
  usable: RankedAntigravityAccount[],
  preferId: string | null,
  avoidIds: ReadonlySet<string>
): RankedAntigravityAccount | null {
  if (!preferId || avoidIds.has(preferId)) return null;
  const preferred = usable.find((account) => account.id === preferId);
  if (!preferred) return null;
  if (preferred.availability === "low" && usable.some((account) => account.availability !== "low")) {
    return null;
  }
  return preferred;
}

/** Single-account mode signs in as one account at a time: new sessions join it, and a switch waits until it stops. */
function chooseSingleAccount(input: {
  strategy: AntigravityRotationStrategy;
  usable: RankedAntigravityAccount[];
  inUse: AntigravityAccountsInUse;
  preferId: string | null;
  avoidIds: ReadonlySet<string>;
  now: number;
}): AntigravityAccountChoice {
  const { strategy, usable, inUse, preferId, avoidIds, now } = input;
  const running = usable.filter((account) => inUse.sessionIds.has(account.id));
  const joined = running.find((account) => account.id === inUse.currentId) ?? running[0];
  if (joined) return use(joined, joined.id !== inUse.currentId);
  // Sessions are running, but on an account with no quota left for this model family.
  if (inUse.sessionIds.size > 0) return { kind: "wait", busyIds: [...inUse.sessionIds] };
  const target = strategy === "smart"
    ? settledAccount(usable, inUse, now)
    : pickAnyUsable(usable, preferId, avoidIds);
  return use(target, target.id !== inUse.currentId);
}

/** Smart rotation with room for multiple concurrent accounts joins a healthy active account unless another is clearly better. */
function chooseSmartMultiAccount(input: {
  usable: RankedAntigravityAccount[];
  inUse: AntigravityAccountsInUse;
  preferId: string | null;
  avoidIds: ReadonlySet<string>;
  now: number;
}): AntigravityAccountChoice {
  const { usable, inUse, preferId, avoidIds, now } = input;
  const warm = pickPreferredWarmAccount(usable, preferId, avoidIds);
  if (warm) return use(warm, inUse.sessionIds.size === 0 && warm.id !== inUse.currentId);

  const best = pickAnyUsable(usable, null, avoidIds);
  if (inUse.sessionIds.size > 0) {
    if (best.needsKickstart) return use(best, false);
    const runningHealthy = usable.find(
      (account) => inUse.sessionIds.has(account.id) && !avoidIds.has(account.id) && account.availability !== "low"
    );
    if (runningHealthy && !clearlyMoreUrgent(best, runningHealthy)) {
      return use(runningHealthy, false);
    }
    return use(best, false);
  }
  const target = avoidIds.size > 0 ? best : settledAccount(usable, inUse, now);
  return use(target, target.id !== inUse.currentId);
}

/**
 * The account the next session should use, from accounts ranked for its model family.
 * `maxConcurrentAccounts` bounds how many distinct accounts may hold active sessions at once
 * (`null` means unlimited; defaults to `1` for `smart` and `null` for other strategies).
 * Quota probes do not count against session concurrency.
 */
export function chooseAntigravityAccount(input: {
  strategy: AntigravityRotationStrategy;
  maxConcurrentAccounts?: number | null;
  ranked: readonly RankedAntigravityAccount[];
  inUse: AntigravityAccountsInUse;
  preferId: string | null;
  avoidIds: ReadonlySet<string>;
  now: number;
}): AntigravityAccountChoice {
  const usable = input.ranked.filter((account) => account.availability !== "blocked");
  if (usable.length === 0) return { kind: "none" };
  const cap = resolveAntigravityMaxConcurrentAccounts(input);
  if (cap === 1) {
    return chooseSingleAccount({
      strategy: input.strategy,
      usable,
      inUse: input.inUse,
      preferId: input.preferId,
      avoidIds: input.avoidIds,
      now: input.now
    });
  }
  if (cap !== null && input.inUse.sessionIds.size >= cap) {
    const running = usable.filter((account) => input.inUse.sessionIds.has(account.id));
    if (running.length === 0) return { kind: "wait", busyIds: [...input.inUse.sessionIds] };
    return use(pickAnyUsable(running, input.preferId, input.avoidIds), false);
  }
  if (input.strategy === "smart") {
    return chooseSmartMultiAccount({
      usable,
      inUse: input.inUse,
      preferId: input.preferId,
      avoidIds: input.avoidIds,
      now: input.now
    });
  }
  return use(pickAnyUsable(usable, input.preferId, input.avoidIds), false);
}

/** Quota checks are lightweight reads and are allowed across accounts regardless of active sessions. */
export function mayCheckAntigravityAccount(): boolean {
  return true;
}
