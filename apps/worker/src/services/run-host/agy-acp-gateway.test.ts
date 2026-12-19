import { beforeEach, describe, expect, it, vi } from "vitest";
import { StatefulSessionLostError } from "@meowbert/run-executor/agent/ports/model-gateway";
import type { BridgeSession } from "@meowbert/run-executor/bridge/index";

type DriverBehavior = (session: BridgeSession) => void;

const mocks = vi.hoisted(() => ({
  behaviors: [] as Array<(session: unknown) => void>,
  hydrateCalls: 0,
  hydrateOptions: [] as Array<{ taskId?: string; webSearch?: boolean } | undefined>,
  driverOptions: [] as Array<{ webSearch?: boolean; isSwarmLane?: boolean }>,
  followUpCalls: [] as Array<{ previousInputLength: number }>,
  rotation: null as null | { accounts: string[]; outOfQuota: Set<string> },
  hydratedIds: [] as string[],
  heldLeases: [] as string[],
  releasedLeases: [] as string[],
  stagedLocalFiles: [] as Array<{ sessionCode: string; sourcePath: string }>
}));

vi.mock("../../lib/db.js", () => ({ query: vi.fn(async () => ({ rows: [] })) }));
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
    constructor(private readonly options: { bridgeSession: unknown; webSearch?: boolean; isSwarmLane?: boolean }) {
      mocks.driverOptions.push({ webSearch: options.webSearch, isSwarmLane: options.isSwarmLane });
    }
    getLatestContextUsage() { return null; }
    isAlive() { return this.alive; }
    setOnIdleExit() { /* noop */ }
    waitForTurnIdle() { return Promise.resolve(this.alive); }
    start() {
      const behavior = mocks.behaviors.shift();
      setTimeout(() => behavior?.(this.options.bridgeSession), 0);
      return Promise.resolve();
    }
    runFollowUpTurn(input: { bridgeSession: unknown; previousInputLength: number }) {
      mocks.followUpCalls.push({ previousInputLength: input.previousInputLength });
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
  void session.claimStart().then(() => session.invokeTool("read_file", { path: "a.txt" }));
};

function createGateway(
  webSearch = false,
  overrides?: { taskId?: string; task?: Record<string, unknown> }
) {
  const run = {
    job: {
      runId: "run-1",
      taskId: overrides?.taskId ?? "task-1",
      toolOptionsOverride: { webSearch, enabledSkills: [], enabledSources: [] }
    },
    bootstrap: { memoryEnabled: false, runtime: { modelType: "agy_acp", model: "gemini" } },
    snapshot: { platform_model_metadata: {}, messages: [], task: overrides?.task ?? {}, interactive_canvas: null }
  };
  return createAgyAwareModelGateway({
    job: run.job as never,
    requireRun: () => run as never,
    directModels: { create: vi.fn() } as never,
    reportTurnUsageError: vi.fn(async () => undefined)
  });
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
    mocks.followUpCalls.length = 0;
    mocks.rotation = null;
    mocks.hydratedIds.length = 0;
    mocks.heldLeases.length = 0;
    mocks.releasedLeases.length = 0;
    mocks.stagedLocalFiles.length = 0;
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
    expect(mocks.driverOptions).toEqual([{ webSearch: true, isSwarmLane: false }]);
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
    expect(first.models.hasLiveSession?.()).toBe(false);
    await first.models.create(turnRequest());
    first.onRunFinished({ status: "completed" });
    await new Promise((resolve) => setTimeout(resolve, 10));

    const followUp = createGateway();
    expect(followUp.models.hasLiveSession?.()).toBe(true);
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
    expect(mocks.followUpCalls).toEqual([{ previousInputLength: 1 }]);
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

    expect(mocks.followUpCalls).toEqual([{ previousInputLength: 1 }]);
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

  it("throws StatefulSessionLostError instead of replaying in place when rolloverOnSessionLoss is set", async () => {
    mocks.rotation = { accounts: ["a", "b"], outOfQuota: new Set() };
    mocks.behaviors.push(failSession, callTool);
    const { models } = createGateway();

    await expect(models.create({
      purpose: "turn",
      rolloverOnSessionLoss: true,
      body: { input: [{ role: "user", content: "hello" }], tools: [] }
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

  it("refuses forked sub-requests against an active ACP session and forwards isSwarmLane for lanes", async () => {
    mocks.behaviors.push(callTool);
    const { models } = createGateway(false, {
      taskId: "lane-1",
      task: { workflow_type: "agent_swarm", workflow_internal_role: "lane" }
    });
    await models.create(turnRequest());
    expect(mocks.driverOptions).toEqual([{ webSearch: false, isSwarmLane: true }]);

    await expect(models.create({
      purpose: "turn",
      headers: { "x-meridian-fork-from": "parent-session-key" },
      body: { input: [{ role: "user", content: "hello" }, { role: "user", content: "handoff" }], tools: [] }
    } as never)).rejects.toThrow(/cannot reuse an active Antigravity ACP session/i);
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

    expect(createGateway(false, { taskId: "swarm-parent" }).models.hasLiveSession?.()).toBe(true);
    expect(createGateway(false, { taskId: "dormant-lane-0" }).models.hasLiveSession?.()).toBe(false);
  });
});
