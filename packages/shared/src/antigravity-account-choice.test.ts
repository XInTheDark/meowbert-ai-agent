import { describe, expect, it } from "vitest";
import {
  ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS,
  chooseAntigravityAccount,
  mayCheckAntigravityAccount,
  type AntigravityAccountsInUse
} from "./antigravity-account-choice.js";
import {
  rankAntigravityAccounts,
  type AntigravityRotationAccount,
  type AntigravityRotationStrategy
} from "./antigravity-rotation.js";

const NOW = Date.UTC(2026, 11, 3, 12);
const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

type Window = [remaining: number, resetsInHours: number | null];

let position = 0;
function account(id: string, short: Window, weekly: Window): AntigravityRotationAccount {
  const bucket = (window: string, [remainingPercent, reset]: Window) => ({
    id: `${id}-${window}`, label: window, window, remainingPercent, resetTime: reset === null ? null : inHours(reset)
  });
  return {
    id, included: true, position: position++, checkedAt: inHours(-0.05), cooldowns: {}, lastPickedAt: null,
    groups: [{ name: "Gemini Models", remainingPercent: null, resetTime: null, models: [], raw: {},
      buckets: [bucket("5h", short), bucket("weekly", weekly)] }]
  };
}

function inUse(input: Partial<AntigravityAccountsInUse> & { currentFor?: number } = {}): AntigravityAccountsInUse {
  return {
    currentId: input.currentId ?? null,
    currentSinceMs: input.currentFor === undefined ? null : NOW - input.currentFor,
    sessionIds: input.sessionIds ?? new Set(),
    busyIds: input.busyIds ?? input.sessionIds ?? new Set()
  };
}

function choose(
  accounts: AntigravityRotationAccount[],
  state: AntigravityAccountsInUse,
  options: { strategy?: AntigravityRotationStrategy; maxConcurrentAccounts?: number | null; preferId?: string; avoid?: string[] } = {}
) {
  const strategy = options.strategy ?? "smart";
  return chooseAntigravityAccount({
    strategy,
    ...(options.maxConcurrentAccounts !== undefined ? { maxConcurrentAccounts: options.maxConcurrentAccounts } : {}),
    ranked: rankAntigravityAccounts({ accounts, settings: { strategy, reservePercent: 5 }, family: "gemini", now: NOW }),
    inUse: state,
    preferId: options.preferId ?? null,
    avoidIds: new Set(options.avoid ?? []),
    now: NOW
  });
}

// "fresher" is somewhat more worth spending than "steady", but not twice as much.
const steady = account("steady", [70, 3], [60, 90]);
const fresher = account("fresher", [100, 5], [75, 90]);
// "expiring" has most of a weekly window left that resets in a day: clearly the one to spend.
const expiring = account("expiring", [100, 5], [90, 20]);

describe("smart rotation uses one account at a time", () => {
  it("stays on the current account within the dwell even when another account is far better", () => {
    const state = inUse({ currentId: "steady", currentFor: ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS - 60_000 });
    expect(choose([steady, expiring], state)).toMatchObject({ kind: "use", id: "steady", becomesCurrent: false });
  });

  it("after the dwell, switches only when another account is clearly more urgent", () => {
    const state = inUse({ currentId: "steady", currentFor: ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS });
    expect(choose([steady, fresher], state)).toMatchObject({ kind: "use", id: "steady" });
    expect(choose([steady, expiring], state)).toMatchObject({ kind: "use", id: "expiring", becomesCurrent: true });
  });

  it("leaves at once when the current account is out of quota or running low", () => {
    const fresh = inUse({ currentFor: 60_000 });
    expect(choose([account("empty", [0, 2], [50, 90]), steady], { ...fresh, currentId: "empty" }))
      .toMatchObject({ kind: "use", id: "steady", becomesCurrent: true });
    expect(choose([account("low", [3, 2], [50, 90]), steady], { ...fresh, currentId: "low" }))
      .toMatchObject({ kind: "use", id: "steady", becomesCurrent: true });
  });

  it("moves to an account whose weekly window has not started only after the dwell", () => {
    const unstarted = account("unstarted", [100, null], [100, null]);
    expect(choose([steady, unstarted], inUse({ currentId: "steady", currentFor: 10 * 60_000 })))
      .toMatchObject({ id: "steady" });
    expect(choose([steady, unstarted], inUse({ currentId: "steady", currentFor: ANTIGRAVITY_MIN_ACCOUNT_DWELL_MS })))
      .toMatchObject({ id: "unstarted", needsKickstart: true, becomesCurrent: true });
  });

  it("joins the account already running instead of starting a better one alongside it", () => {
    const state = inUse({ currentId: "steady", currentFor: 3 * HOUR, sessionIds: new Set(["steady"]) });
    expect(choose([steady, expiring], state)).toMatchObject({ kind: "use", id: "steady", becomesCurrent: false });
  });

  it("waits rather than start a second account while the running one is out for this model family", () => {
    const empty = account("empty", [0, 2], [50, 90]);
    const state = inUse({ currentId: "empty", currentFor: HOUR, sessionIds: new Set(["empty"]) });
    expect(choose([empty, steady], state)).toEqual({ kind: "wait", busyIds: ["empty"] });
  });

  it("does not wait for a quota probe on another account before switching", () => {
    const empty = account("empty", [0, 2], [50, 90]);
    const state = inUse({ currentId: "empty", currentFor: HOUR, sessionIds: new Set(), busyIds: new Set(["empty"]) });
    expect(choose([empty, steady], state)).toMatchObject({ kind: "use", id: "steady" });
  });

  it("retries on the current account after a crash instead of hopping to another", () => {
    const state = inUse({ currentId: "steady", currentFor: HOUR });
    expect(choose([steady, fresher], state, { avoid: ["steady"] })).toMatchObject({ id: "steady" });
  });

  it("settles on the best account when none is current, and reports when all are out", () => {
    expect(choose([steady, expiring], inUse())).toMatchObject({ id: "expiring", becomesCurrent: true });
    expect(choose([account("out", [0, 2], [0, 50])], inUse())).toEqual({ kind: "none" });
  });
});

describe("other strategies", () => {
  it("run accounts side by side, keep a parked session's account, and move off one that failed", () => {
    const state = inUse({ currentId: "steady", sessionIds: new Set(["steady"]) });
    expect(choose([steady, expiring], state, { strategy: "fixed_order" })).toMatchObject({ id: "steady" });
    expect(choose([steady, expiring], state, { strategy: "balanced" })).toMatchObject({ id: "expiring", becomesCurrent: false });
    expect(choose([steady, expiring], state, { strategy: "balanced", preferId: "steady" })).toMatchObject({ id: "steady" });
    expect(choose([steady, expiring], state, { strategy: "fixed_order", avoid: ["steady"] })).toMatchObject({ id: "expiring" });
  });
});

describe("multi-account smart rotation and concurrency limits", () => {
  it("opens another account when maxConcurrentAccounts > 1 and the running account is out of quota", () => {
    const empty = account("empty", [0, 2], [50, 90]);
    const state = inUse({ currentId: "empty", currentFor: HOUR, sessionIds: new Set(["empty"]) });
    expect(choose([empty, steady], state, { maxConcurrentAccounts: 2 })).toMatchObject({ kind: "use", id: "steady" });
  });

  it("waits once maxConcurrentAccounts is reached and all running accounts are out of quota", () => {
    const emptyA = account("empty-a", [0, 2], [50, 90]);
    const emptyB = account("empty-b", [0, 2], [50, 90]);
    const state = inUse({ currentId: "empty-a", currentFor: HOUR, sessionIds: new Set(["empty-a", "empty-b"]) });
    expect(choose([emptyA, emptyB, steady], state, { maxConcurrentAccounts: 2 }))
      .toEqual({ kind: "wait", busyIds: ["empty-a", "empty-b"] });
    expect(choose([emptyA, emptyB, steady], state, { maxConcurrentAccounts: null }))
      .toMatchObject({ kind: "use", id: "steady" });
  });

  it("joins a healthy active account when another is only marginally better, but opens a clearly better or unstarted one", () => {
    const state = inUse({ currentId: "steady", currentFor: HOUR, sessionIds: new Set(["steady"]) });
    expect(choose([steady, fresher], state, { maxConcurrentAccounts: 2 })).toMatchObject({ kind: "use", id: "steady" });
    expect(choose([steady, expiring], state, { maxConcurrentAccounts: 2 })).toMatchObject({ kind: "use", id: "expiring" });
    const unstarted = account("unstarted", [100, null], [100, null]);
    expect(choose([steady, unstarted], state, { maxConcurrentAccounts: 2 })).toMatchObject({ kind: "use", id: "unstarted", needsKickstart: true });
  });

  it("keeps a task's warm parked account when room allows under multi-account smart rotation", () => {
    const state = inUse({ currentId: "expiring", currentFor: HOUR, sessionIds: new Set(["expiring"]) });
    expect(choose([steady, expiring], state, { maxConcurrentAccounts: 2, preferId: "steady" }))
      .toMatchObject({ kind: "use", id: "steady" });
  });

  it("enforces maxConcurrentAccounts for non-smart strategies when explicitly set", () => {
    const empty = account("empty", [0, 2], [50, 90]);
    const state = inUse({ sessionIds: new Set(["empty"]) });
    expect(choose([empty, steady], state, { strategy: "balanced", maxConcurrentAccounts: 1 }))
      .toEqual({ kind: "wait", busyIds: ["empty"] });
    expect(choose([empty, steady], state, { strategy: "balanced", maxConcurrentAccounts: 2 }))
      .toMatchObject({ kind: "use", id: "steady" });
  });
});

describe("quota checks", () => {
  it("allows lightweight quota checks across accounts", () => {
    expect(mayCheckAntigravityAccount()).toBe(true);
  });
});
