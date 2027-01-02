import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface AccountRow {
  id: string;
  rotation_included: boolean;
  quota_groups_json: unknown[];
  quota_checked_at: Date;
  quota_cooldowns_json: Record<string, string>;
  last_picked_at: Date | null;
  rotation_current_since: Date | null;
  oauth_token_encrypted: string;
  acp_auth_state_encrypted: string;
}

// A stand-in for the few tables rotation reads and writes, enough to run leases for real.
const db = vi.hoisted(() => {
  const state = {
    settings: {} as Record<string, unknown>,
    accounts: [] as AccountRow[],
    leases: [] as Array<{ id: string; credential_id: string; purpose: string }>,
    kickstartChecks: [] as string[]
  };
  const byId = (id: unknown) => state.accounts.find((account) => account.id === id);
  async function run(sql: string, params: unknown[] = []): Promise<{ rows: unknown[] }> {
    if (sql.includes("platform_settings")) return { rows: [{ antigravity_rotation_json: state.settings }] };
    if (sql.includes("INSERT INTO antigravity_account_leases") && sql.includes("VALUES")) {
      state.leases.push({ id: String(params[0]), credential_id: String(params[1]), purpose: String(params[2]) });
    } else if (sql.startsWith("DELETE FROM antigravity_account_leases WHERE id")) {
      state.leases = state.leases.filter((lease) => lease.id !== params[0]);
    } else if (sql.includes("lease_purposes")) {
      return { rows: state.accounts.map((account) => {
        const purposes = [...new Set(state.leases.filter((lease) => lease.credential_id === account.id).map((lease) => lease.purpose))];
        return { ...account, lease_purposes: purposes.length > 0 ? purposes : null, now: new Date() };
      }) };
    } else if (sql.includes("SET last_picked_at")) {
      byId(params[0])!.last_picked_at = new Date();
      if (params[1]) state.kickstartChecks.push(String(params[0]));
    } else if (sql.includes("SET rotation_current_since = NULL")) {
      for (const account of state.accounts) if (account.id !== params[0]) account.rotation_current_since = null;
    } else if (sql.includes("SET rotation_current_since = now()")) {
      byId(params[0])!.rotation_current_since = new Date();
    } else if (sql.includes("RETURNING id, oauth_token_encrypted, acp_auth_state_encrypted, true AS is_active")) {
      const account = byId(params[0]);
      return { rows: account ? [{ ...account, is_active: true }] : [] };
    } else if (sql.includes("SET quota_groups_json")) {
      Object.assign(byId(params[0])!, { quota_groups_json: JSON.parse(String(params[1])), quota_checked_at: new Date() });
    }
    return { rows: [] };
  }
  return { state, run };
});
const probe = vi.hoisted(() => ({ groups: [] as unknown[] }));

vi.mock("../../lib/db.js", () => ({
  query: db.run,
  withTransaction: (fn: (client: unknown) => Promise<unknown>) => fn({ query: db.run })
}));
vi.mock("../../lib/config.js", () => ({ config: { security: { jwtSecret: "secret" } } }));
vi.mock("@meowbert/shared/antigravity-crypto", () => ({ decryptAntigravitySecret: (value: string) => value }));
vi.mock("@meowbert/shared/antigravity-usage-probe", () => ({
  probeAntigravityUsage: vi.fn(async () => ({ groups: probe.groups }))
}));
import { acquireRotationCredential, isAgyQuotaError, recordRotationFailure } from "./agy-rotation.js";

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

function gemini(remaining: number, reset: string | null) {
  return [{ name: "Gemini Models", remainingPercent: null, resetTime: null, models: [], raw: {},
    buckets: [{ id: "w", label: "Weekly", window: "weekly", remainingPercent: remaining, resetTime: reset }] }];
}

function row(id: string, remaining: number, reset: string | null = inDays(1)): AccountRow {
  return {
    id, rotation_included: true, quota_groups_json: gemini(remaining, reset), quota_checked_at: new Date(),
    quota_cooldowns_json: {}, last_picked_at: null, rotation_current_since: null,
    oauth_token_encrypted: "{}", acp_auth_state_encrypted: "{}"
  };
}

const pick = (input: { avoid?: string[]; prefer?: string; signal?: AbortSignal } = {}) => acquireRotationCredential({
  model: "gemini-pro",
  preferCredentialId: input.prefer ?? null,
  avoidCredentialIds: new Set(input.avoid ?? []),
  signal: input.signal
});
const pickId = async (input?: Parameters<typeof pick>[0]) => (await pick(input))?.credentialId ?? null;

beforeEach(() => {
  db.state.settings = { enabled: true, strategy: "fixed_order" };
  db.state.accounts = [row("a", 50), row("b", 90)];
  db.state.leases = [];
  db.state.kickstartChecks = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Antigravity rotation", () => {
  it("leaves the selected account in charge while rotation is off", async () => {
    db.state.settings = { enabled: false };
    expect(await pick()).toBeNull();
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "Quota exhausted" })).toBe(false);
  });

  it("avoids an account that failed this turn, but reuses it when nothing else has quota", async () => {
    expect(await pickId()).toBe("a");
    expect(await pickId({ avoid: ["a"] })).toBe("b");
    expect(await pickId({ avoid: ["a", "b"] })).toBe("a");
  });

  it("reports when the next account resets once all are out of quota", async () => {
    const reset = inDays(1);
    db.state.accounts = [row("a", 0, reset), row("b", 0, reset)];
    await expect(pick()).rejects.toThrow(`resets at ${reset}`);
  });

  it("sets an account aside only for quota errors", async () => {
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "ACP error: You have reached your individual quota." })).toBe(true);
    expect(await recordRotationFailure({ credentialId: "a", model: "gemini-pro", message: "Antigravity ACP turn was cancelled." })).toBe(false);
    expect(isAgyQuotaError("ACP error (code 429): RESOURCE_EXHAUSTED")).toBe(true);
  });

  it("schedules a fast quota refresh when picking an unstarted account to kickstart", async () => {
    db.state.accounts = [row("unstarted", 100, null)];
    expect(await pickId()).toBe("unstarted");
    expect(db.state.kickstartChecks).toEqual(["unstarted"]);
  });

  it("holds a lease while a session runs and drops it on release", async () => {
    const lease = await pick();
    expect(db.state.leases).toEqual([expect.objectContaining({ credential_id: "a", purpose: "session" })]);
    await lease!.release();
    await lease!.release();
    expect(db.state.leases).toEqual([]);
  });
});

describe("smart rotation", () => {
  beforeEach(() => {
    db.state.settings = { enabled: true, strategy: "smart" };
  });

  it("starts every concurrent session on the same account", async () => {
    const first = await pick();
    db.state.accounts[0].quota_groups_json = gemini(100, inDays(0.5));
    const second = await pick();
    expect(second!.credentialId).toBe(first!.credentialId);
    expect(new Set(db.state.leases.map((lease) => lease.credential_id)).size).toBe(1);
  });

  it("waits for runs on an account that ran out before starting another, then switches", async () => {
    vi.useFakeTimers();
    const running = await pick();
    expect(running!.credentialId).toBe("b");
    db.state.accounts.find((account) => account.id === "b")!.quota_groups_json = gemini(0, inDays(2));

    let next: string | null | undefined;
    void pick().then((lease) => { next = lease?.credentialId ?? null; });
    await vi.advanceTimersByTimeAsync(20_000);
    expect(next).toBeUndefined();
    expect(db.state.leases.map((lease) => lease.credential_id)).toEqual(["b"]);

    await running!.release();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(next).toBe("a");
    expect(db.state.accounts.find((account) => account.id === "a")!.rotation_current_since).not.toBeNull();
  });

  it("stops waiting when the run is cancelled", async () => {
    await pick();
    db.state.accounts.find((account) => account.id === "b")!.quota_groups_json = gemini(0, inDays(2));
    const controller = new AbortController();
    const waiting = pick({ signal: controller.signal });
    controller.abort(new Error("Run cancelled."));
    await expect(waiting).rejects.toThrow("Run cancelled.");
  });

  it("reads the real quota of an account that hit a quota error even when checked seconds ago", async () => {
    const running = await pick();
    probe.groups = gemini(0, inDays(3));
    await running!.release();
    expect(await recordRotationFailure({ credentialId: "b", model: "gemini-pro", message: "RESOURCE_EXHAUSTED" })).toBe(true);
    expect(db.state.accounts.find((account) => account.id === "b")!.quota_groups_json).toEqual(probe.groups);
    expect(db.state.leases).toEqual([]);
  });

  it("allows multiple accounts concurrently when maxConcurrentAccounts > 1 without evicting", async () => {
    db.state.settings = { enabled: true, strategy: "smart", maxConcurrentAccounts: 2 };
    const first = await pick();
    expect(first!.credentialId).toBe("b");
    db.state.accounts.find((account) => account.id === "b")!.quota_groups_json = gemini(0, inDays(2));
    const second = await pick();
    expect(second!.credentialId).toBe("a");
    expect(second!.switchedAccount).toBe(false);
    expect(new Set(db.state.leases.map((lease) => lease.credential_id))).toEqual(new Set(["a", "b"]));
  });
});
