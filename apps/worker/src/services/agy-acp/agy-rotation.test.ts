import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../../lib/db.js", () => ({ query }));
import { isAgyQuotaError, pickRotationCredential, recordRotationFailure } from "./agy-rotation.js";

function row(id: string, remaining: number, reset: string) {
  return {
    id, rotation_included: true, quota_checked_at: new Date(), quota_cooldowns_json: {}, last_picked_at: null,
    quota_groups_json: [{ name: "Gemini Models", remainingPercent: null, resetTime: null, models: [], raw: {},
      buckets: [{ id: "w", label: "Weekly", window: "weekly", remainingPercent: remaining, resetTime: reset }] }]
  };
}

const reset = new Date(Date.now() + 86_400_000).toISOString();
let enabled = true;
let accounts: ReturnType<typeof row>[] = [];

beforeEach(() => {
  enabled = true;
  accounts = [row("a", 50, reset), row("b", 90, reset)];
  query.mockReset().mockImplementation(async (sql: string) => {
    if (sql.includes("platform_settings")) return { rows: [{ antigravity_rotation_json: { enabled, strategy: "fixed_order" } }] };
    return { rows: sql.startsWith("SELECT") ? accounts : [] };
  });
});

const pick = (avoid: string[] = []) => pickRotationCredential({ model: "gemini-pro", avoidCredentialIds: new Set(avoid) });

describe("Antigravity rotation", () => {
  it("leaves the selected account in charge while rotation is off", async () => {
    enabled = false;
    expect(await pick()).toBeNull();
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "Quota exhausted" })).toBe(false);
  });

  it("avoids an account that failed this turn, but reuses it when nothing else has quota", async () => {
    expect(await pick()).toBe("a");
    expect(await pick(["a"])).toBe("b");
    expect(await pick(["a", "b"])).toBe("a");
  });

  it("reports when the next account resets once all are out of quota", async () => {
    accounts = [row("a", 0, reset), row("b", 0, reset)];
    await expect(pick()).rejects.toThrow(`resets at ${reset}`);
  });

  it("sets an account aside only for quota errors", async () => {
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "ACP error: You have reached your individual quota." })).toBe(true);
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "Antigravity ACP turn was cancelled." })).toBe(false);
    expect(isAgyQuotaError("ACP error (code 429): RESOURCE_EXHAUSTED")).toBe(true);
  });

  it("schedules a fast quota refresh when picking an unstarted account to kickstart", async () => {
    accounts = [
      { ...row("unstarted", 100, ""), quota_groups_json: [{ name: "Gemini Models", remainingPercent: null, resetTime: null, models: [], raw: {},
        buckets: [{ id: "w", label: "Weekly", window: "weekly", remainingPercent: 100, resetTime: null }] }] }
    ];
    expect(await pick()).toBe("unstarted");
    expect(query).toHaveBeenCalledWith(expect.stringContaining("quota_next_check_at"), ["unstarted", true]);
  });
});
