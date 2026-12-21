import { describe, expect, it, vi } from "vitest";
import type { AgyAcpDriver } from "./agy-acp-driver.js";
import { AgySessionPool, type PooledAgySession } from "./agy-session-pool.js";

function fakeDriver(): AgyAcpDriver {
  let alive = true;
  return {
    isAlive: () => alive,
    setOnIdleExit: () => undefined,
    stop: vi.fn(async () => { alive = false; })
  } as unknown as AgyAcpDriver;
}

function session(taskId: string): PooledAgySession {
  return {
    taskId,
    sessionCode: `code-${taskId}`,
    credentialId: "cred-1",
    driver: fakeDriver(),
    agyModel: "gemini",
    agyThinkingLevel: null,
    webSearch: false,
    lastInputLength: 1,
    prefixFingerprint: "fp",
    ownedTail: { callIds: [], hasText: false }
  };
}

const criteria = { agyModel: "gemini", agyThinkingLevel: null, webSearch: false };

describe("AgySessionPool", () => {
  it("hands warm sessions to the keeper on shutdown, and stops ones that no longer fit without keeping them", async () => {
    const pool = new AgySessionPool();
    const kept: string[] = [];
    pool.setKeeper(async (parked, expiresAtMs) => {
      kept.push(`${parked.taskId}:${expiresAtMs > Date.now()}`);
    });

    const stale = session("task-stale");
    pool.park(stale, 60_000);
    expect(pool.take("task-stale", { ...criteria, agyModel: "other" })).toEqual({ session: null, missReason: "model changed" });
    expect(stale.driver.stop).toHaveBeenCalled();
    expect(kept).toEqual([]);

    const warm = session("task-warm");
    pool.park(warm, 60_000);
    await pool.clearAll();
    expect(kept).toEqual(["task-warm:true"]);
    expect(warm.driver.stop).toHaveBeenCalled();
    expect(pool.size).toBe(0);
  });

  it("returns the parked session with what it produced last, once", () => {
    const pool = new AgySessionPool();
    const parked = { ...session("task-1"), ownedTail: { callIds: ["call-1"], hasText: false } };
    pool.park(parked, 60_000);

    const taken = pool.take("task-1", criteria);
    expect(taken.session?.ownedTail).toEqual({ callIds: ["call-1"], hasText: false });
    expect(pool.take("task-1", criteria)).toEqual({ session: null, missReason: "none parked" });
    void parked.driver.stop();
  });

  it("tracks pool-full eviction keeps so follow-ups and clearAll wait for them to finish", async () => {
    const pool = new AgySessionPool();
    let releaseKeep!: () => void;
    let keepFinished = false;
    pool.setKeeper(async (parked) => {
      if (parked.taskId === "task-0") {
        await new Promise<void>((resolve) => { releaseKeep = resolve; });
        keepFinished = true;
      }
    });

    for (let i = 0; i < 33; i += 1) {
      pool.park(session(`task-${i}`), 60_000);
    }

    let waited = false;
    const waitPromise = pool.waitForPendingPark("task-0").then(() => { waited = true; });
    let cleared = false;
    const clearPromise = pool.clearAll().then(() => { cleared = true; });
    await Promise.resolve();
    expect(waited).toBe(false);
    expect(cleared).toBe(false);

    releaseKeep();
    await Promise.all([waitPromise, clearPromise]);
    expect(keepFinished).toBe(true);
    expect(waited).toBe(true);
    expect(cleared).toBe(true);
  });
});
