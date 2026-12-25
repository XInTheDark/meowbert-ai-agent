import { beforeEach, describe, expect, it, vi } from "vitest";
import { StatefulSessionLostError } from "@meowbert/run-executor/agent/ports/model-gateway";
import type { BridgeSession } from "@meowbert/run-executor/bridge/index";

type DriverBehavior = (session: BridgeSession) => void;

const mocks = vi.hoisted(() => ({
  behaviors: [] as Array<(session: unknown) => void>,
  hydrateCalls: 0,
  hydrateOptions: [] as Array<{ taskId?: string; webSearch?: boolean } | undefined>,
  driverOptions: [] as Array<{ webSearch?: boolean }>,
  waitForTurnIdleArgs: [] as number[],
  followUpCalls: [] as Array<{ previousInputLength: number; ownedCalls: number }>,
  // The first prompt each started session was given.
  prompts: [] as string[],
  parkDelayMs: 0,
  rotation: null as null | { accounts: string[]; outOfQuota: Set<string> },
  hydratedIds: [] as string[],
  heldLeases: [] as string[],
  releasedLeases: [] as string[],
  stagedLocalFiles: [] as Array<{ sessionCode: string; sourcePath: string }>,
  keptSessionRows: new Map<string, Record<string, unknown>>()
}));

vi.mock("../../lib/db.js", () => ({
  query: vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.includes("FROM antigravity_acp_sessions")) {
      const taskId = typeof params?.[0] === "string" ? params[0] : "";
      const row = mocks.keptSessionRows.get(taskId);
      if (sql.startsWith("DELETE")) mocks.keptSessionRows.delete(taskId);
      return { rows: row ? [row] : [] };
    }
    return { rows: [] };
  })
}));
vi.mock("../agent-swarm/budget.js", () => ({ chargeSwarmStep: vi.fn() }));
vi.mock("../agent-swarm/config.js", () => ({ loadSwarmRunContext: vi.fn(async () => null) }));
vi.mock("../tasks/platform-usage.js", () => ({ platformUsageRecorder: {} }));
vi.mock("../agy-acp/agy-profile-dir.js", () => ({
  hydrateSelectedAgyProfile: vi.fn(async (options?: { taskId?: string; webSearch?: boolean }) => {
    mocks.hydrateCalls += 1;
    mocks.hydrateOptions.push(options);
    return { credentialId: "selected" };
  }),
  hydrateAgyProfileById: vi.fn(async (credentialId: string) => {
    mocks.hydratedIds.push(credentialId);
    return { credentialId };
  })
}));
vi.mock("../agy-acp/agy-rotation.js", () => ({
  acquireRotationCredential: vi.fn(async (input: { avoidCredentialIds: ReadonlySet<string> }) => {
    if (!mocks.rotation) return null;
    const usable = mocks.rotation.accounts.filter((id) => !mocks.rotation!.outOfQuota.has(id));
    if (usable.length === 0) throw new Error("Every Antigravity account in rotation is out of quota.");
    const credentialId = usable.find((id) => !input.avoidCredentialIds.has(id)) ?? usable[0];
    mocks.heldLeases.push(credentialId);
    return {
      credentialId,
      switchedAccount: false,
      release: async () => {
        mocks.heldLeases.splice(mocks.heldLeases.indexOf(credentialId), 1);
        mocks.releasedLeases.push(credentialId);
      }
    };
  }),
  recordRotationFailure: vi.fn(async (input: { credentialId: string; message: string }) => {
    if (!mocks.rotation || !input.message.includes("quota")) return false;
    mocks.rotation.outOfQuota.add(input.credentialId);
    return true;
  })
}));
vi.mock("../agy-acp/agy-bridge-host.js", () => {
  const sessions = new Map<string, unknown>();
  return {
    ensureWorkerBridgeHost: vi.fn(async () => ({
      registry: {
        register: ({ runId, session, sessionCode }: { runId: string; session: unknown; sessionCode?: string }) => {
          sessions.set(runId, session);
          return { sessionCode: sessionCode ?? runId };
        },
        unregister: (runId: string) => sessions.delete(runId)
      },
      stageLocalFile: vi.fn(async (sessionCode: string, input: { sourcePath: string; fileName: string; mimeType: string | null; sizeBytes: number }) => {
        mocks.stagedLocalFiles.push({ sessionCode, sourcePath: input.sourcePath });
        return { stagedPath: `/tmp/media/${input.fileName}`, mimeType: input.mimeType, sizeBytes: input.sizeBytes };
      })
    }))
  };
});
vi.mock("../agy-acp/agy-acp-driver.js", () => ({
  AgyAcpDriver: class {
    private alive = true;
    constructor(private readonly options: { bridgeSession: unknown; webSearch?: boolean }) {
      mocks.driverOptions.push({ webSearch: options.webSearch });
    }
    getLatestContextUsage() { return null; }
    isAlive() { return this.alive; }
    setOnIdleExit() { /* noop */ }
    async waitForTurnIdle(waitMs: number) {
      mocks.waitForTurnIdleArgs.push(waitMs);
      if (mocks.parkDelayMs > 0) await new Promise((resolve) => setTimeout(resolve, mocks.parkDelayMs));
      return this.alive;
    }
    start() {
      const behavior = mocks.behaviors.shift();
      setTimeout(() => behavior?.(this.options.bridgeSession), 0);
      return Promise.resolve();
    }
    runFollowUpTurn(input: { bridgeSession: unknown; previousInputLength: number; ownedTail?: { callIds: readonly string[] } }) {
      mocks.followUpCalls.push({ previousInputLength: input.previousInputLength, ownedCalls: input.ownedTail?.callIds.length ?? 0 });
      const behavior = mocks.behaviors.shift();
      setTimeout(() => behavior?.(input.bridgeSession), 0);
      return Promise.resolve();
    }
    stop() {
      this.alive = false;
      return Promise.resolve();
    }
  }
}));

const { agySessionPool } = await import("../agy-acp/agy-session-pool.js");
const { createAgyAwareModelGateway } = await import("./agy-acp-gateway.js");

const failSession: DriverBehavior = (session) => session.fail("Antigravity quota exhausted.");
const callTool: DriverBehavior = (session) => {
  void session.claimStart().then((prompt) => {
    const first = prompt.content[0];
    mocks.prompts.push(first?.type === "text" ? first.text : "");
    return session.invokeTool("read_file", { path: "a.txt" });
  });
};

// Makes one tool call, then dies once the run has answered it.
const callToolThenFail: DriverBehavior = (session) => {
  void session.claimStart().then(async () => {
    await session.invokeTool("read_file", { path: "a.txt" });
    setTimeout(() => session.fail("Antigravity quota exhausted."), 0);
  });
};

function createGateway(
  webSearch = false,
  overrides?: {
    taskId?: string;
    task?: Record<string, unknown>;
    job?: Record<string, unknown>;
    runtime?: Record<string, unknown>;
    directModels?: { create: ReturnType<typeof vi.fn> };
  }
) {
  const run = {
    job: {
      runId: "run-1",
      taskId: overrides?.taskId ?? "task-1",
      toolOptionsOverride: { webSearch, enabledSkills: [], enabledSources: [] },
      ...(overrides?.job ?? {})
    },
    bootstrap: {
      memoryEnabled: false,
      runtime: { modelType: "agy_acp", model: "gemini", ...(overrides?.runtime ?? {}) }
    },
    snapshot: { platform_model_metadata: {}, messages: [], task: overrides?.task ?? {}, interactive_canvas: null }
  };
  const directModels = overrides?.directModels ?? { create: vi.fn() };
  return {
    run,
    directModels,
    ...createAgyAwareModelGateway({
      job: run.job as never,
      requireRun: () => run as never,
      directModels: directModels as never,
      reportTurnUsageError: vi.fn(async () => undefined)
    })
  };
}

function followUpRequest() {
  return {
    purpose: "turn",
    body: { input: [{ role: "user", content: "hello" }, { role: "user", content: "follow up" }], tools: [] }
  } as never;
}

function turnRequest() {
  return {
    purpose: "turn",
    body: { input: [{ role: "user", content: "hello" }], tools: [] }
  } as never;
}

describe("createAgyAwareModelGateway", () => {
  beforeEach(async () => {
    await agySessionPool.clearAll();
    mocks.behaviors.length = 0;
    mocks.hydrateCalls = 0;
    mocks.hydrateOptions.length = 0;
    mocks.driverOptions.length = 0;
    mocks.waitForTurnIdleArgs.length = 0;
    mocks.prompts.length = 0;
    mocks.followUpCalls.length = 0;
    mocks.parkDelayMs = 0;
    mocks.rotation = null;
    mocks.hydratedIds.length = 0;
    mocks.heldLeases.length = 0;
    mocks.releasedLeases.length = 0;
    mocks.stagedLocalFiles.length = 0;
    mocks.keptSessionRows.clear();
  });

  it("moves through every rotation account that is out of quota within one turn", async () => {
    mocks.rotation = { accounts: ["a", "b", "c", "d"], outOfQuota: new Set() };
    mocks.behaviors.push(failSession, failSession, failSession, callTool);

    const response = await createGateway().models.create(turnRequest());

    expect(response.response).toBeDefined();
    expect(mocks.hydratedIds).toEqual(["a", "b", "c", "d"]);
    expect(mocks.hydrateCalls).toBe(0);
    // Each failed session gave up its account before the next one started.
    expect(mocks.releasedLeases).toEqual(["a", "b", "c"]);
    expect(mocks.heldLeases).toEqual(["d"]);
  });

  it("stops with a clear error once no rotation account has quota", async () => {
    mocks.rotation = { accounts: ["a", "b"], outOfQuota: new Set() };
    mocks.behaviors.push(failSession, failSession);

    await expect(createGateway().models.create(turnRequest())).rejects.toThrow("out of quota");
    expect(mocks.hydratedIds).toEqual(["a", "b"]);
  });

  it("forwards the task webSearch flag into the hydrated profile and ACP driver", async () => {
    mocks.behaviors.push(callTool);
    const { models } = createGateway(true);

    await models.create(turnRequest());

    expect(mocks.hydrateOptions).toEqual([{ taskId: "task-1", webSearch: true }]);
    expect(mocks.driverOptions).toEqual([{ webSearch: true }]);
  });

  it("replays the turn on a fresh ACP session when the current one fails", async () => {
    mocks.behaviors.push(failSession, callTool);
    const { models } = createGateway();

    const result = await models.create(turnRequest());

    expect(mocks.hydrateCalls).toBe(2);
    const output = (result.response as { output: Array<{ type: string; name?: string }> }).output;
    expect(output.some((item) => item.type === "function_call" && item.name === "read_file")).toBe(true);
  });

  it("gives up after repeated ACP session failures in one turn", async () => {
    mocks.behaviors.push(failSession, failSession, failSession);
    const { models } = createGateway();

    await expect(models.create(turnRequest())).rejects.toThrow(/quota exhausted/);
    expect(mocks.hydrateCalls).toBe(3);
  });

  it("parks a completed ACP session and hooks a follow-up run onto it", async () => {
    mocks.behaviors.push(callTool, callTool);
    const first = createGateway();
    expect(await first.models.hasLiveSession?.()).toBe(false);
    await first.models.create(turnRequest());
    first.onRunFinished({ status: "completed" });
    await new Promise((resolve) => setTimeout(resolve, 10));

    const followUp = createGateway();
    expect(await followUp.models.hasLiveSession?.()).toBe(true);
    await followUp.models.create({
      purpose: "turn",
      body: {
        input: [
          { role: "user", content: "hello" },
          { role: "user", content: "follow up" }
        ],
        tools: []
      }
    } as never);

    expect(mocks.hydrateCalls).toBe(1);
    // The follow-up is told which call the parked session made itself, so it is not sent back to it.
    expect(mocks.followUpCalls).toEqual([{ previousInputLength: 1, ownedCalls: 1 }]);
  });

  it("parks a session without its account lease and takes a new lease for the follow-up", async () => {
    mocks.rotation = { accounts: ["a", "b"], outOfQuota: new Set() };
    mocks.behaviors.push(callTool, callTool);
    const first = createGateway();
    await first.models.create(turnRequest());
    first.onRunFinished({ status: "completed" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(mocks.heldLeases).toEqual([]);

    await createGateway().models.create(followUpRequest());

    // The follow-up is told which call the parked session made itself, so it is not sent back to it.
    expect(mocks.followUpCalls).toEqual([{ previousInputLength: 1, ownedCalls: 1 }]);
    expect(mocks.heldLeases).toEqual(["a"]);
  });

  it("drops a parked session signed in as another account than the one rotation leased", async () => {
    mocks.rotation = { accounts: ["a", "b"], outOfQuota: new Set() };
    mocks.behaviors.push(callTool, callTool);
    const first = createGateway();
    await first.models.create(turnRequest());
    first.onRunFinished({ status: "completed" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    mocks.rotation.outOfQuota.add("a");

    await createGateway().models.create(followUpRequest());

    expect(mocks.followUpCalls).toEqual([]);
    expect(mocks.hydratedIds).toEqual(["a", "b"]);
  });

  it("stages workspace files for the active ACP session via models.stageNativeFile", async () => {
    mocks.behaviors.push(callTool);
    const { models } = createGateway();
    await models.create(turnRequest());

    const staged = await models.stageNativeFile!({
      sourcePath: "/workspace/audio.mp3",
      fileName: "audio.mp3",
      mimeType: "audio/mpeg",
      sizeBytes: 1234,
      mtimeMs: 100
    });

    expect(staged).toEqual({ stagedPath: "/tmp/media/audio.mp3", mimeType: "audio/mpeg", sizeBytes: 1234 });
    expect(mocks.stagedLocalFiles).toEqual([{ sessionCode: "run-1", sourcePath: "/workspace/audio.mp3" }]);
  });

  it("throws StatefulSessionLostError instead of replaying in place when the session dies mid-run", async () => {
    mocks.rotation = { accounts: ["a", "b"], outOfQuota: new Set() };
    mocks.behaviors.push(callToolThenFail, callTool);
    const { models } = createGateway();
    const first = await models.create(turnRequest());
    const call = (first.response as { output: Array<{ type: string; call_id?: string }> }).output
      .find((item) => item.type === "function_call")!;

    await expect(models.create({
      purpose: "turn",
      rolloverOnSessionLoss: true,
      body: {
        input: [
          { role: "user", content: "hello" },
          call,
          { type: "function_call_output", call_id: call.call_id, output: "contents" }
        ],
        tools: []
      }
    } as never)).rejects.toBeInstanceOf(StatefulSessionLostError);
    // Account "a" was retired and cooled down before throwing, without starting "b" on the old huge input.
    expect(mocks.hydratedIds).toEqual(["a"]);
    expect(mocks.releasedLeases).toEqual(["a"]);
    expect(mocks.heldLeases).toEqual([]);

    // The executor's retry after rolling over the window starts cleanly on account "b".
    const retried = await models.create(turnRequest());
    expect(retried.response).toBeDefined();
    expect(mocks.hydratedIds).toEqual(["a", "b"]);
    expect(mocks.heldLeases).toEqual(["b"]);
  });

  it("reports a lost session without leasing a rotation account when no session holds the conversation", async () => {
    mocks.rotation = { accounts: ["a"], outOfQuota: new Set(["a"]) };
    mocks.behaviors.push(callTool);
    const { models } = createGateway();

    await expect(models.create({ ...(followUpRequest() as object), rolloverOnSessionLoss: true } as never))
      .rejects.toBeInstanceOf(StatefulSessionLostError);
    expect(mocks.hydratedIds).toEqual([]);
    expect(mocks.heldLeases).toEqual([]);
    expect(mocks.releasedLeases).toEqual([]);

    // Once the window is rolled over, the request is sent without the flag, and rotation leases an account.
    mocks.rotation.outOfQuota.clear();
    const retried = await models.create(turnRequest());
    expect(retried.response).toBeDefined();
    expect(mocks.hydratedIds).toEqual(["a"]);
  });

  it("continues on a parked session that holds the conversation, and refuses one whose conversation changed", async () => {
    mocks.behaviors.push(callTool, callTool, callTool);
    const park = async () => {
      const gateway = createGateway();
      await gateway.models.create(turnRequest());
      gateway.onRunFinished({ status: "completed" });
      await new Promise((resolve) => setTimeout(resolve, 10));
    };

    await park();
    await createGateway().models.create({ ...(followUpRequest() as object), rolloverOnSessionLoss: true } as never);
    expect(mocks.followUpCalls).toHaveLength(1);
    expect(mocks.hydrateCalls).toBe(1);
    await agySessionPool.clearAll();

    await park();
    const edited = createGateway();
    expect(await edited.models.hasLiveSession?.()).toBe(true);
    await expect(edited.models.create({
      purpose: "turn",
      rolloverOnSessionLoss: true,
      body: { input: [{ role: "user", content: "an edited first message" }, { role: "user", content: "follow up" }], tools: [] }
    } as never)).rejects.toBeInstanceOf(StatefulSessionLostError);
    expect(mocks.followUpCalls).toHaveLength(1);
    expect(mocks.hydrateCalls).toBe(2);
  });

  it("refuses forked sub-requests against an active ACP session and detects completion modes", async () => {
    mocks.behaviors.push(callTool);
    const { models } = createGateway(false, {
      taskId: "lane-1",
      task: { workflow_type: "agent_swarm", workflow_internal_role: "lane" }
    });
    await models.create(turnRequest());
    expect(mocks.prompts).toEqual([expect.stringContaining("calling `submit` via")]);

    await expect(models.create({
      purpose: "turn",
      headers: { "x-meridian-fork-from": "parent-session-key" },
      body: { input: [{ role: "user", content: "hello" }, { role: "user", content: "handoff" }], tools: [] }
    } as never)).rejects.toThrow(/cannot reuse an active Antigravity ACP session/i);

    mocks.driverOptions.length = 0;
    mocks.waitForTurnIdleArgs.length = 0;
    mocks.prompts.length = 0;
    mocks.behaviors.push(callTool, callTool, callTool);
    await createGateway(false, { taskId: "lh-1" }).models.create({
      purpose: "turn",
      body: { input: [{ role: "user", content: "work" }], tools: [{ type: "function", name: "submit_response" }] }
    } as never);
    await createGateway(false, { taskId: "lh-2" }).models.create({
      purpose: "turn",
      body: { input: [{ role: "user", content: "review" }], tools: [{ type: "function", name: "submit_review" }] }
    } as never);
    await createGateway(false, { taskId: "idle-1", job: { mode: "compact_only", contextAction: "idle" } }).models.create(turnRequest());
    expect(mocks.prompts).toEqual([
      expect.stringContaining("`submit_response`"),
      expect.stringContaining("`submit_review`"),
      expect.stringContaining("notes-only")
    ]);
  });

  it("releases account leases and retires active sessions on exhausted retries, model fallback, and signal aborts", async () => {
    // Exhausted retries clean up active session and lease so a later retry starts fresh cleanly.
    mocks.rotation = { accounts: ["a"], outOfQuota: new Set() };
    const failTransient: DriverBehavior = (session) => session.fail("transient crash");
    mocks.behaviors.push(failTransient, failTransient, failTransient, callTool);
    const gw = createGateway();
    await expect(gw.models.create(turnRequest())).rejects.toThrow(/transient crash/);
    expect(mocks.heldLeases).toEqual([]);
    await expect(gw.models.create(turnRequest())).resolves.toBeDefined();
    expect(mocks.heldLeases).toEqual(["a"]);

    // Fallback to another agy_acp model retires the old ACP session and starts a fresh one.
    mocks.behaviors.push(callTool);
    gw.run.bootstrap.runtime.model = "claude-acp";
    await gw.models.create(followUpRequest());
    expect(mocks.hydratedIds).toHaveLength(5);

    // Fallback away from agy_acp retires the active ACP session and releases its lease before calling directModels.
    gw.directModels.create.mockResolvedValueOnce({ response: { id: "direct", output: [] }, weightedTokens: 10 });
    gw.run.bootstrap.runtime.modelType = "openai";
    await gw.models.create(followUpRequest());
    expect(mocks.heldLeases).toEqual([]);
    expect(gw.directModels.create).toHaveBeenCalledOnce();

    // Timed-run abort retires the active session so the finalization turn starts fresh.
    mocks.behaviors.push(() => { /* stay pending until abort */ }, callTool);
    const timedGw = createGateway(false, { taskId: "timed-1" });
    const controller = new AbortController();
    const pendingTurn = timedGw.models.create({
      purpose: "turn",
      signal: controller.signal,
      body: { input: [{ role: "user", content: "work" }], tools: [] }
    } as never);
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort(new Error("RUN_TIME_LIMIT_REACHED"));
    await expect(pendingTurn).rejects.toThrow("RUN_TIME_LIMIT_REACHED");
    await expect(timedGw.models.create(followUpRequest())).resolves.toBeDefined();
  });

  it("detects prefix divergence (branch edit / new_context) and waits for pending parks before resuming", async () => {
    mocks.parkDelayMs = 30;
    mocks.behaviors.push(callTool, callTool, callTool);

    // Immediate follow-up waits for in-flight park and reuses the session instead of starting cold.
    const first = createGateway(false, { taskId: "race-1" });
    await first.models.create(turnRequest());
    const parking = first.onRunFinished({ status: "completed" });
    const second = createGateway(false, { taskId: "race-1" });
    await second.models.create(followUpRequest());
    await parking;
    expect(mocks.hydrateCalls).toBe(1);
    expect(mocks.followUpCalls).toHaveLength(1);

    // Mid-run prefix change (e.g. new_context with same/larger item count) retires and starts fresh.
    await second.models.create({
      purpose: "turn",
      body: {
        input: [
          { role: "developer", content: "new window" },
          { role: "user", content: "follow up" }
        ],
        tools: []
      }
    } as never);
    expect(mocks.hydrateCalls).toBe(2);

    // Parked session with a divergent branch prefix (same length) is dropped instead of reused.
    mocks.parkDelayMs = 0;
    await second.onRunFinished({ status: "completed" });
    mocks.behaviors.push(callTool);
    const third = createGateway(false, { taskId: "race-1" });
    await third.models.create({
      purpose: "turn",
      body: {
        input: [
          { role: "developer", content: "edited branch" },
          { role: "user", content: "follow up" },
          { role: "user", content: "next" }
        ],
        tools: []
      }
    } as never);
    expect(mocks.hydrateCalls).toBe(3);
    expect(mocks.followUpCalls).toHaveLength(1);

    // Compact-only discard with no active runtime evicts the parked session for that taskId.
    await third.onRunFinished({ status: "completed" });
    expect(agySessionPool.size).toBe(1);
    await createGateway(false, { taskId: "race-1" }).onRunFinished({ status: "completed", sessionRetention: "discard" });
    expect(agySessionPool.size).toBe(0);
  });

  it("discards sessions with discard retention and protects priority parked sessions from eviction", async () => {
    // Discard retention stops instead of parking (e.g. one-shot Check lanes).
    mocks.behaviors.push(callTool);
    const checkLane = createGateway(false, { taskId: "check-lane" });
    await checkLane.models.create(turnRequest());
    checkLane.onRunFinished({ status: "completed", sessionRetention: "discard" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(agySessionPool.size).toBe(0);

    // Priority parked session (waiting swarm parent) survives when 32 dormant lanes fill the pool.
    mocks.behaviors.push(callTool);
    const parent = createGateway(false, { taskId: "swarm-parent" });
    await parent.models.create(turnRequest());
    parent.onRunFinished({ status: "completed", sessionRetention: "priority" });
    await new Promise((resolve) => setTimeout(resolve, 10));

    for (let i = 0; i < 33; i += 1) {
      mocks.behaviors.push(callTool);
      const lane = createGateway(false, { taskId: `dormant-lane-${i}` });
      await lane.models.create(turnRequest());
      lane.onRunFinished({ status: "completed" });
    }
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(await createGateway(false, { taskId: "swarm-parent" }).models.hasLiveSession?.()).toBe(true);
    expect(await createGateway(false, { taskId: "dormant-lane-0" }).models.hasLiveSession?.()).toBe(false);
  });

  it("reports a matching kept session in the database as a live session for Full idle compaction", async () => {
    mocks.keptSessionRows.set("kept-task", {
      credential_id: "selected",
      agy_model: "gemini",
      agy_thinking_level: null,
      web_search: false,
      last_input_length: 2,
      prefix_fingerprint: "fp"
    });

    expect(await createGateway(false, { taskId: "kept-task" }).models.hasLiveSession?.()).toBe(true);
    expect(await createGateway(true, { taskId: "kept-task" }).models.hasLiveSession?.()).toBe(false);
    expect(await createGateway(false, { taskId: "kept-task", runtime: { model: "other" } }).models.hasLiveSession?.()).toBe(false);
  });

  it("reuses a parked session when earlier tool items return with reordered JSONB keys and waits generously to park", async () => {
    mocks.behaviors.push(callTool, callTool);
    const first = createGateway(false, { taskId: "jsonb-order" });
    await first.models.create({
      purpose: "turn",
      body: {
        input: [
          { role: "user", content: "hello" },
          { type: "function_call", call_id: "c1", name: "exec", arguments: "{\"code\":\"1\"}", status: "completed", extra: undefined },
          { type: "function_call_output", call_id: "c1", output: "{\"ok\":true}" }
        ],
        tools: []
      }
    } as never);
    await first.onRunFinished({ status: "completed" });
    expect(mocks.waitForTurnIdleArgs).toEqual([30_000]);

    // PostgreSQL jsonb returns object keys sorted by length then lexicographically, without undefined fields.
    const second = createGateway(false, { taskId: "jsonb-order" });
    await second.models.create({
      purpose: "turn",
      rolloverOnSessionLoss: true,
      body: {
        input: [
          { content: "hello", role: "user" },
          { name: "exec", type: "function_call", status: "completed", call_id: "c1", arguments: "{\"code\":\"1\"}" },
          { type: "function_call_output", output: "{\"ok\":true}", call_id: "c1" },
          { role: "user", content: "follow up" }
        ],
        tools: []
      }
    } as never);

    expect(mocks.hydrateCalls).toBe(1);
    expect(mocks.followUpCalls).toEqual([{ previousInputLength: 3, ownedCalls: 1 }]);
  });
});
