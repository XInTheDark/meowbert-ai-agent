import type { AntigravityRotationStrategy, RankedAntigravityAccount } from "./antigravity-rotation.js";

/** Smart rotation stays on an account at least this long before it moves to another by choice. */
export const ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS = 60 * 60_000;

/** Another account must be about twice as urgent to spend before smart rotation leaves the current one. */
const SWITCH_SCORE_MARGIN = Math.log(2);

/** What is signed in on this deployment right now, as rotation leases record it. */
export interface AntigravityAccountsInUse {
  /** The account smart rotation last settled on. It stays current between runs. */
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
  /** Smart rotation must not start another account until these accounts stop running. */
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

/** Smart rotation signs in as one account at a time: new sessions join it, and a switch waits until it stops. */
function chooseSingleAccount(
  usable: RankedAntigravityAccount[],
  inUse: AntigravityAccountsInUse,
  now: number
): AntigravityAccountChoice {
  const running = usable.filter((account) => inUse.sessionIds.has(account.id));
  const joined = running.find((account) => account.id === inUse.currentId) ?? running[0];
  if (joined) return use(joined, joined.id !== inUse.currentId);
  // Sessions are running, but on an account with no quota left for this model family.
  if (inUse.sessionIds.size > 0) return { kind: "wait", busyIds: [...inUse.sessionIds] };
  const target = settledAccount(usable, inUse, now);
  const otherBusy = [...inUse.busyIds].filter((id) => id !== target.id);
  if (otherBusy.length > 0) return { kind: "wait", busyIds: otherBusy };
  return use(target, target.id !== inUse.currentId);
}

/**
 * The account the next session should use, from accounts ranked for its model family.
 * `preferId` is the account of a parked session for the task, kept when it has quota so its prompt
 * cache survives. `avoidIds` are accounts that already failed this turn. Smart rotation ignores both:
 * it stays on the current account and retries there rather than hop between accounts.
 */
export function chooseAntigravityAccount(input: {
  strategy: AntigravityRotationStrategy;
  ranked: readonly RankedAntigravityAccount[];
  inUse: AntigravityAccountsInUse;
  preferId: string | null;
  avoidIds: ReadonlySet<string>;
  now: number;
}): AntigravityAccountChoice {
  const usable = input.ranked.filter((account) => account.availability !== "blocked");
  if (usable.length === 0) return { kind: "none" };
  if (input.strategy !== "smart") return use(pickAnyUsable(usable, input.preferId, input.avoidIds), false);
  return chooseSingleAccount(usable, input.inUse, input.now);
}

/** Whether a quota check may sign in as this account now. Smart rotation checks only the account in use. */
export function mayCheckAntigravityAccount(
  strategy: AntigravityRotationStrategy,
  credentialId: string,
  inUse: AntigravityAccountsInUse
): boolean {
  if (strategy !== "smart") return true;
  return credentialId === inUse.currentId && [...inUse.busyIds].every((id) => id === credentialId);
}
