import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeSession } from "@meowbert/run-executor/bridge/index";

type DriverBehavior = (session: BridgeSession) => void;

const mocks = vi.hoisted(() => ({
  behaviors: [] as Array<(session: unknown) => void>,
  hydrateCalls: 0,
  hydrateOptions: [] as Array<{ taskId?: string; webSearch?: boolean } | undefined>,
  driverOptions: [] as Array<{ webSearch?: boolean }>,
  rotation: null as null | { accounts: string[]; outOfQuota: Set<string> },
  hydratedIds: [] as string[]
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
  pickRotationCredential: vi.fn(async (input: { avoidCredentialIds: ReadonlySet<string> }) => {
    if (!mocks.rotation) return null;
    const usable = mocks.rotation.accounts.filter((id) => !mocks.rotation!.outOfQuota.has(id));
    if (usable.length === 0) throw new Error("Every Antigravity account in rotation is out of quota.");
    return usable.find((id) => !input.avoidCredentialIds.has(id)) ?? usable[0];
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
        register: ({ runId, session }: { runId: string; session: unknown }) => {
          sessions.set(runId, session);
          return { sessionCode: runId };
        },
        unregister: (runId: string) => sessions.delete(runId)
      }
    }))
  };
});
vi.mock("../agy-acp/agy-acp-driver.js", () => ({
  AgyAcpDriver: class {
    constructor(private readonly options: { bridgeSession: unknown; webSearch?: boolean }) {
      mocks.driverOptions.push({ webSearch: options.webSearch });
    }
    getLatestContextUsage() { return null; }
    start() {
      const behavior = mocks.behaviors.shift();
      setTimeout(() => behavior?.(this.options.bridgeSession), 0);
      return Promise.resolve();
    }
    stop() { return Promise.resolve(); }
  }
}));

const { createAgyAwareModelGateway } = await import("./agy-acp-gateway.js");

const failSession: DriverBehavior = (session) => session.fail("Antigravity quota exhausted.");
const callTool: DriverBehavior = (session) => {
  void session.claimStart().then(() => session.invokeTool("read_file", { path: "a.txt" }));
};

function createGateway(webSearch = false) {
  const run = {
    job: {
      runId: "run-1",
      taskId: "task-1",
      toolOptionsOverride: { webSearch, enabledSkills: [], enabledSources: [] }
    },
    bootstrap: { memoryEnabled: false, runtime: { modelType: "agy_acp", model: "gemini" } },
    snapshot: { platform_model_metadata: {}, messages: [], task: {}, interactive_canvas: null }
  };
  return createAgyAwareModelGateway({
    job: run.job as never,
    requireRun: () => run as never,
    directModels: { create: vi.fn() } as never,
    reportTurnUsageError: vi.fn(async () => undefined)
  });
}

function turnRequest() {
  return {
    purpose: "turn",
    body: { input: [{ role: "user", content: "hello" }], tools: [] }
  } as never;
}

describe("createAgyAwareModelGateway", () => {
  beforeEach(() => {
    mocks.behaviors.length = 0;
    mocks.hydrateCalls = 0;
    mocks.hydrateOptions.length = 0;
    mocks.driverOptions.length = 0;
    mocks.rotation = null;
    mocks.hydratedIds.length = 0;
  });

  it("moves through every rotation account that is out of quota within one turn", async () => {
    mocks.rotation = { accounts: ["a", "b", "c", "d"], outOfQuota: new Set() };
    mocks.behaviors.push(failSession, failSession, failSession, callTool);

    const response = await createGateway().models.create(turnRequest());

    expect(response.response).toBeDefined();
    expect(mocks.hydratedIds).toEqual(["a", "b", "c", "d"]);
    expect(mocks.hydrateCalls).toBe(0);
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
});
