import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));
vi.mock("./platform-usage.js", () => ({ platformUsageRecorder: {} }));

import { query } from "../../lib/db.js";
import { getUserMonthlySubscriptionQuotaStatus, getUserUsageHeadroom } from "./subscription-usage.js";

const NOW = new Date("2026-03-31T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

interface Plan { usage_limits_json: unknown; monthly_token_quota: string }

// Answers the plan lookup from `plans` and the usage sums from `events`, honoring every window the
// query asks for.
function useLedger(plans: Plan[], events: Array<{ daysAgo: number; weightedTokens: number }>): void {
  vi.mocked(query).mockImplementation((async (sql: string, params: unknown[]) => {
    if (sql.includes("FROM subscription_plans")) return { rows: plans };
    const [, earliest, now, ...windowStarts] = (params as string[]).map((value) => new Date(value).getTime());
    const row: Record<string, string> = {};
    windowStarts.forEach((start, index) => {
      row[`total_${index}`] = String(events
        .map((event) => ({ at: NOW.getTime() - event.daysAgo * DAY_MS, tokens: event.weightedTokens }))
        .filter((event) => event.at >= earliest && event.at < now && event.at >= start)
        .reduce((total, event) => total + event.tokens, 0));
    });
    return { rows: [row] };
  }) as never);
}

describe("subscription usage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now: NOW });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reports no quota for a user whose plans set no limits", async () => {
    useLedger([{ usage_limits_json: [], monthly_token_quota: "0" }], [{ daysAgo: 1, weightedTokens: 10_000 }]);

    await expect(getUserMonthlySubscriptionQuotaStatus("user-1")).resolves.toBeNull();
    await expect(getUserUsageHeadroom("user-1")).resolves.toBeNull();
  });

  it("checks each rolling window against its own limit", async () => {
    useLedger(
      [{ usage_limits_json: [{ weightedTokens: 100, durationDays: 1 }, { weightedTokens: 1_000, durationDays: 7 }], monthly_token_quota: "0" }],
      [{ daysAgo: 0.5, weightedTokens: 40 }, { daysAgo: 3, weightedTokens: 900 }, { daysAgo: 10, weightedTokens: 5_000 }]
    );

    await expect(getUserMonthlySubscriptionQuotaStatus("user-1")).resolves.toEqual({ used: 940, limit: 1_000, exceeded: false });
    await expect(getUserUsageHeadroom("user-1")).resolves.toBe(60);
  });

  it("reports the window that is over its limit", async () => {
    useLedger(
      [{ usage_limits_json: [{ weightedTokens: 100, durationDays: 1 }, { weightedTokens: 1_000, durationDays: 7 }], monthly_token_quota: "0" }],
      [{ daysAgo: 0.5, weightedTokens: 150 }]
    );

    await expect(getUserMonthlySubscriptionQuotaStatus("user-1")).resolves.toEqual({ used: 150, limit: 100, exceeded: true });
    await expect(getUserUsageHeadroom("user-1")).resolves.toBe(-50);
  });

  it("treats a plan's monthly quota as a 30-day limit", async () => {
    useLedger([{ usage_limits_json: null, monthly_token_quota: "500" }], [{ daysAgo: 20, weightedTokens: 450 }, { daysAgo: 40, weightedTokens: 450 }]);

    await expect(getUserMonthlySubscriptionQuotaStatus("user-1")).resolves.toEqual({ used: 450, limit: 500, exceeded: false });
    await expect(getUserUsageHeadroom("user-1")).resolves.toBe(50);
  });
});
