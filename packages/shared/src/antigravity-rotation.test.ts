import { describe, expect, it } from "vitest";
import {
  ANTIGRAVITY_ACTIVE_CHECK_INTERVAL_MS,
  ANTIGRAVITY_IDLE_CHECK_INTERVAL_MS,
  antigravityFamiliesWithQuota,
  antigravityQuotaFamily,
  computeNextAntigravityQuotaCheckMs,
  effectiveAntigravityBucketState,
  normalizeAntigravityRotationSettings,
  rankAntigravityAccounts,
  type AntigravityRotationAccount,
  type AntigravityRotationStrategy
} from "./antigravity-rotation.js";

const NOW = Date.UTC(2026, 11, 3, 12);
const HOUR = 3_600_000;
const inHours = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

type Window = [remaining: number, resetsInHours: number | null];

function group(name: string, short: Window, weekly: Window) {
  const bucket = (window: string, [remainingPercent, reset]: Window) => ({
    id: `${name}-${window}`, label: window, window, remainingPercent, resetTime: reset === null ? null : inHours(reset)
  });
  return { name, remainingPercent: null, resetTime: null, models: [], raw: {}, buckets: [bucket("5h", short), bucket("weekly", weekly)] };
}

let position = 0;
function account(id: string, short: Window, weekly: Window, extra: Partial<AntigravityRotationAccount> = {}): AntigravityRotationAccount {
  return {
    id, included: true, position: position++, groups: [group("Gemini Models", short, weekly)],
    checkedAt: inHours(-0.05), cooldowns: {}, lastPickedAt: null, ...extra
  };
}

function rank(strategy: AntigravityRotationStrategy, accounts: AntigravityRotationAccount[], family = "gemini" as const) {
  return rankAntigravityAccounts({ accounts, settings: { strategy, reservePercent: 5 }, family, now: NOW });
}
const ids = (ranked: Array<{ id: string }>) => ranked.map((entry) => entry.id);

describe("rankAntigravityAccounts", () => {
  it("smart spends weekly quota that is about to expire before an account that just reset", () => {
    expect(ids(rank("smart", [account("fresh", [100, 5], [100, 160]), account("expiring", [100, 5], [60, 10])])))
      .toEqual(["expiring", "fresh"]);
  });

  it("smart saves an account that is ahead of its weekly pace even if its reset comes first", () => {
    const accounts = [account("overspent", [100, 5], [10, 80]), account("on-pace", [100, 5], [80, 120])];
    expect(ids(rank("smart", accounts))).toEqual(["on-pace", "overspent"]);
    expect(ids(rank("soonest_reset", accounts))).toEqual(["overspent", "on-pace"]);
  });

  it("smart prefers the account whose 5-hour window refills sooner when weekly quota is equal", () => {
    expect(ids(rank("smart", [account("late", [50, 4.5], [50, 84]), account("soon", [50, 0.5], [50, 84])])))
      .toEqual(["soon", "late"]);
  });

  it("smart does not let an about-to-reset 5-hour window override a severely overspent weekly window", () => {
    const overspentWeekly = account("overspent-weekly", [100, 0.05], [15, 140]);
    const healthyWeekly = account("healthy-weekly", [100, 5], [80, 100]);
    expect(ids(rank("smart", [overspentWeekly, healthyWeekly]))).toEqual(["healthy-weekly", "overspent-weekly"]);
  });

  it("balanced follows the tightest window and alternates between equal accounts", () => {
    expect(ids(rank("balanced", [account("tight", [100, 5], [20, 50]), account("even", [60, 2], [60, 50])])))
      .toEqual(["even", "tight"]);
    expect(ids(rank("balanced", [
      account("just-used", [80, 5], [80, 50], { lastPickedAt: inHours(-0.1) }),
      account("rested", [80, 5], [80, 50], { lastPickedAt: inHours(-3) })
    ]))).toEqual(["rested", "just-used"]);
  });

  it("fixed order keeps the list order but passes over accounts near or out of quota", () => {
    const ranked = rank("fixed_order", [
      account("empty", [0, 2], [50, 50]), account("low", [4, 2], [50, 50]),
      account("second", [30, 2], [30, 50]), account("third", [100, 2], [100, 50])
    ]);
    expect(ids(ranked)).toEqual(["second", "third", "low", "empty"]);
    expect(ranked.at(-1)).toMatchObject({ availability: "blocked", availableAt: inHours(2) });
  });

  it("waits for the last empty window, and treats a window past its reset as full", () => {
    expect(rank("smart", [account("both", [0, 2], [0, 70])])[0]).toMatchObject({ availability: "blocked", availableAt: inHours(70) });
    expect(rank("smart", [account("reset", [0, -0.1], [50, 70])])[0]).toMatchObject({ availability: "ready" });
  });

  it("keeps model families apart for quota and cooldowns", () => {
    const entry = account("a", [0, 2], [50, 50], { cooldowns: { third_party: inHours(-1) } });
    entry.groups!.push(group("Claude and GPT models", [90, 3], [90, 60]));
    const thirdParty = () => rankAntigravityAccounts({
      accounts: [entry], settings: { strategy: "smart", reservePercent: 5 }, family: "third_party", now: NOW
    })[0];
    expect(rank("smart", [entry])[0].availability).toBe("blocked");
    expect(thirdParty().availability).toBe("ready");
    entry.cooldowns.third_party = inHours(0.1);
    expect(thirdParty()).toMatchObject({ availability: "blocked", availableAt: inHours(0.1) });
  });

  it("still tries accounts that were never checked, and leaves out excluded ones", () => {
    expect(ids(rank("smart", [
      account("excluded", [100, 5], [100, 100], { included: false }),
      account("unchecked", [0, null], [0, null], { groups: null, checkedAt: null }),
      account("known", [50, 3], [50, 50])
    ]))).toEqual(["known", "unchecked"]);
  });

  it("does not block an account forever on an old reading without a reset time", () => {
    expect(rank("smart", [account("a", [0, null], [50, 50])])[0].availability).toBe("blocked");
    expect(rank("smart", [account("a", [0, null], [50, 50], { checkedAt: inHours(-2) })])[0].availability).toBe("unknown");
  });

  it("kickstarts unstarted accounts early across smart, soonest_reset, and balanced", () => {
    const expiring = account("expiring", [100, 5], [60, 10]);
    const unstartedNull = account("unstarted-null", [100, null], [100, null]);
    const unstartedPast = account("unstarted-past", [100, -1], [100, -2]);
    const unstartedFullWindow = account("unstarted-placeholder", [100, 5], [100, 168], { checkedAt: inHours(0) });
    const startedFull = account("started-full", [100, 3], [100, 120]);
    const partialNoReset = account("partial-no-reset", [50, null], [50, null]);

    const smartRanked = rank("smart", [expiring, unstartedNull]);
    expect(ids(smartRanked)).toEqual(["unstarted-null", "expiring"]);
    expect(smartRanked[0].needsKickstart).toBe(true);
    expect(smartRanked[1].needsKickstart).toBeUndefined();

    expect(ids(rank("smart", [expiring, unstartedPast]))).toEqual(["unstarted-past", "expiring"]);
    expect(ids(rank("smart", [expiring, unstartedFullWindow]))).toEqual(["unstarted-placeholder", "expiring"]);
    expect(ids(rank("soonest_reset", [expiring, unstartedNull, partialNoReset]))).toEqual([
      "unstarted-null", "expiring", "partial-no-reset"
    ]);
    expect(ids(rank("balanced", [startedFull, unstartedNull]))).toEqual(["unstarted-null", "started-full"]);
    expect(ids(rank("fixed_order", [expiring, unstartedNull]))).toEqual(["expiring", "unstarted-null"]);
  });

  it("alternates between multiple unstarted accounts using lastPickedAt", () => {
    const picked = account("picked", [100, null], [100, null], { lastPickedAt: inHours(-0.01) });
    const untouched = account("untouched", [100, null], [100, null], { lastPickedAt: null });
    expect(ids(rank("smart", [picked, untouched]))).toEqual(["untouched", "picked"]);
  });
});

describe("rotation settings", () => {
  it("stays off for missing or invalid stored settings", () => {
    expect(normalizeAntigravityRotationSettings({})).toEqual({
      enabled: false,
      strategy: "smart",
      reservePercent: 5,
      maxConcurrentAccounts: 1
    });
    expect(normalizeAntigravityRotationSettings({ enabled: true, strategy: "balanced" })).toEqual({
      enabled: true,
      strategy: "balanced",
      reservePercent: 5,
      maxConcurrentAccounts: null
    });
    expect(normalizeAntigravityRotationSettings({ enabled: true, strategy: "smart", maxConcurrentAccounts: 3 })).toEqual({
      enabled: true,
      strategy: "smart",
      reservePercent: 5,
      maxConcurrentAccounts: 3
    });
    expect(normalizeAntigravityRotationSettings({ enabled: true, strategy: "smart", maxConcurrentAccounts: null })).toEqual({
      enabled: true,
      strategy: "smart",
      reservePercent: 5,
      maxConcurrentAccounts: null
    });
    expect(normalizeAntigravityRotationSettings({ enabled: true, strategy: "gone" }).enabled).toBe(false);
  });

  it("maps model IDs and quota group names to the same family", () => {
    expect(antigravityQuotaFamily("gemini-3.8-flash")).toBe(antigravityQuotaFamily("Gemini Models"));
    expect(antigravityQuotaFamily("claude-sonnet-5-5")).toBe(antigravityQuotaFamily("Claude and GPT models"));
  });
});

describe("quota refresh scheduling helpers", () => {
  it("schedules active accounts every 3m, idle accounts every 15m, and pulls forward for imminent resets", () => {
    const farGroups = [group("Gemini Models", [60, 4], [80, 100])];
    expect(computeNextAntigravityQuotaCheckMs({ groups: farGroups, active: true, now: NOW }))
      .toBe(NOW + ANTIGRAVITY_ACTIVE_CHECK_INTERVAL_MS);
    expect(computeNextAntigravityQuotaCheckMs({ groups: farGroups, active: false, now: NOW }))
      .toBe(NOW + ANTIGRAVITY_IDLE_CHECK_INTERVAL_MS);

    const imminentGroups = [group("Gemini Models", [0, 5 / 60], [80, 100])];
    expect(computeNextAntigravityQuotaCheckMs({ groups: imminentGroups, active: false, now: NOW }))
      .toBe(NOW + 5 * 60_000 + 15_000);

    const verySoonGroups = [group("Gemini Models", [0, 5 / 3600], [80, 100])];
    expect(computeNextAntigravityQuotaCheckMs({ groups: verySoonGroups, active: false, now: NOW }))
      .toBe(NOW + 30_000);
  });

  it("treats elapsed reset timestamps as refilled in effectiveAntigravityBucketState", () => {
    expect(effectiveAntigravityBucketState({
      id: "5h", label: "5-hour", window: "5h", remainingPercent: 0, resetTime: inHours(-0.1)
    }, NOW)).toEqual({ remainingPercent: 100, resetTime: null, unstarted: true });
    expect(effectiveAntigravityBucketState({
      id: "5h", label: "5-hour", window: "5h", remainingPercent: 40, resetTime: inHours(2)
    }, NOW)).toEqual({ remainingPercent: 40, resetTime: inHours(2), unstarted: false });
  });

  it("identifies families with usable quota for cooldown clearing", () => {
    const groups = [
      group("Gemini Models", [50, 2], [80, 50]),
      group("Claude and GPT models", [0, 2], [80, 50])
    ];
    expect(antigravityFamiliesWithQuota(groups, NOW)).toEqual(["gemini"]);
  });
});
