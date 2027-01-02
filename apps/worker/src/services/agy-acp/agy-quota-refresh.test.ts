import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { queryMock, probeMock } = vi.hoisted(() => ({
  queryMock: vi.fn(),
  probeMock: vi.fn()
}));

vi.mock("../../lib/db.js", () => ({ query: queryMock }));
vi.mock("../../lib/config.js", () => ({ config: { security: { jwtSecret: "secret" } } }));
vi.mock("@meowbert/shared/antigravity-crypto", () => ({ decryptAntigravitySecret: (value: string) => value }));
vi.mock("@meowbert/shared/antigravity-usage-probe", () => ({ probeAntigravityUsage: probeMock }));

import { checkQuotaAfterFailure, refreshDueAgyQuotas } from "./agy-quota-refresh.js";

function dueRow(id: string, is_active = false) {
  return { id, oauth_token_encrypted: id, acp_auth_state_encrypted: id, is_active };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Antigravity background quota refresh", () => {
  it("refreshes multiple included accounts sequentially with a stagger under smart rotation", async () => {
    vi.useFakeTimers();
    const probedAt: Array<{ id: string; t: number }> = [];
    const updates: Array<{ id: string; next: Date }> = [];

    queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("platform_settings")) {
        return { rows: [{ antigravity_rotation_json: { enabled: true, strategy: "smart", maxConcurrentAccounts: 1 } }] };
      }
      if (sql.includes("FOR UPDATE SKIP LOCKED")) {
        expect(params).toEqual([3, true]);
        return { rows: [dueRow("acc-1", true), dueRow("acc-2", false)] };
      }
      if (sql.includes("SET quota_groups_json")) {
        updates.push({ id: String(params[0]), next: params[2] as Date });
      }
      return { rows: [] };
    });

    probeMock.mockImplementation(async ({ oauthTokenJson }: { oauthTokenJson: string }) => {
      probedAt.push({ id: oauthTokenJson, t: Date.now() });
      return {
        groups: [{
          name: "Gemini Models",
          remainingPercent: null,
          resetTime: null,
          models: [],
          raw: {},
          buckets: [{
            id: "5h",
            label: "5-hour",
            window: "5h",
            remainingPercent: 50,
            resetTime: new Date(Date.now() + 2 * 3_600_000).toISOString()
          }]
        }]
      };
    });

    const start = Date.now();
    const pending = refreshDueAgyQuotas({ staggerMs: 3_000 });
    await vi.advanceTimersByTimeAsync(3_000);
    await pending;

    expect(probedAt.map((entry) => entry.id)).toEqual(["acc-1", "acc-2"]);
    expect(probedAt[1].t - probedAt[0].t).toBeGreaterThanOrEqual(3_000);
    // Active account gets 3m interval; idle account gets 15m interval.
    expect(updates[0].next.getTime() - start).toBe(3 * 60_000);
    expect(updates[1].next.getTime() - (start + 3_000)).toBe(15 * 60_000);
  });

  it("still refreshes the selected account when rotation is disabled", async () => {
    queryMock.mockImplementation(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("platform_settings")) {
        return { rows: [{ antigravity_rotation_json: { enabled: false } }] };
      }
      if (sql.includes("FOR UPDATE SKIP LOCKED")) {
        expect(params).toEqual([3, false]);
        return { rows: [dueRow("selected-1", false)] };
      }
      return { rows: [] };
    });
    probeMock.mockResolvedValue({ groups: [] });

    await refreshDueAgyQuotas({ staggerMs: 0 });
    expect(probeMock).toHaveBeenCalledTimes(1);
  });

  it("deduplicates concurrent post-failure probes for the same account", async () => {
    let releaseProbe!: () => void;
    const gate = new Promise<void>((resolve) => { releaseProbe = resolve; });
    queryMock.mockImplementation(async (sql: string) => {
      if (sql.includes("RETURNING id")) return { rows: [dueRow("acc-1", true)] };
      return { rows: [] };
    });
    probeMock.mockImplementation(async () => {
      await gate;
      return { groups: [] };
    });

    const first = checkQuotaAfterFailure("acc-1");
    const second = checkQuotaAfterFailure("acc-1");
    releaseProbe();
    await Promise.all([first, second]);

    expect(probeMock).toHaveBeenCalledTimes(1);
  });
});
