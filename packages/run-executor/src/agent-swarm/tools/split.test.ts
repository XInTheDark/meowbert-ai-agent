import { describe, expect, it, vi } from "vitest";
import { normalizeAgentSwarmSettings } from "@meowbert/shared";
import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { createPromptEnvelope } from "../../agent/prompt-envelope.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import { createSwarmActivity } from "../activity.js";
import type { SwarmBackend } from "../backend.js";
import { buildSwarmFunctionTools } from "../../agent-tools/swarm.js";
import { buildSwarmBudgetSummary } from "../prompt.js";
import { prepareLaneRun } from "../lane-run.js";
import { handleDiverge } from "./diverge.js";
import { handleSplit } from "./split.js";

function setup() {
  const backend = {
    forkLanes: vi.fn(async (_run, input) => input.lanes.map((lane) => ({
      taskId: lane.taskId, label: lane.label, title: lane.title
    }))),
    emitEvent: vi.fn()
  } satisfies Partial<SwarmBackend>;
  const call: ResponseFunctionToolCall = {
    id: "item-1",
    type: "function_call",
    call_id: "call-split",
    name: "split",
    arguments: "{}"
  };
  const ctx = {
    taskId: "root",
    envRoot: "/project",
    assertNotCancelled: vi.fn(),
    swarm: {
      run: {
        swarmTaskId: "root",
        rootTaskPath: "tasks/root",
        settings: normalizeAgentSwarmSettings({}),
        router: null,
        lane: null,
        ancestorLaneIds: [],
        withinDiverge: false,
        forcedSubmitReason: null,
        budgetNoteSent: false,
        activity: createSwarmActivity()
      },
      runtime: { model: "test", provider: { kind: "platform", baseUrl: "https://provider" }, payload: {} },
      runToolOptions: { enabledSkills: [], enabledSources: [] },
      loadedToolGroups: [],
      turn: {
        envelope: createPromptEnvelope("test", []),
        responseTools: [],
        codeModeTools: [],
        requestItemCount: 0
      },
      compactForFork: vi.fn(async (items) => items)
    }
  } as unknown as ToolDispatchContext;
  const state = { conversationItems: [call], runPersistedItems: [], commandStep: 0 } as unknown as ToolDispatchState;
  return { backend, call, ctx, state };
}

describe("handleSplit wait option", () => {
  it.each([undefined, null, true])("parks by default when wait is %s", async (wait) => {
    const { backend, call, ctx, state } = setup();
    call.arguments = JSON.stringify({
      lanes: [{ title: "Research", direction: "Look into options.", weight: null }],
      spine_path: null,
      ...(wait !== undefined ? { wait } : {})
    });
    const result = await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    expect(result).toMatchObject({ output: { waiting: true } });
    expect(state.swarmPark).toEqual({ reason: "lanes" });
  });

  it("keeps the caller running without parking when wait is false", async () => {
    const { backend, call, ctx, state } = setup();
    call.arguments = JSON.stringify({
      lanes: [{ title: "Research", direction: "Look into options.", weight: null }],
      spine_path: null,
      wait: false
    });
    const result = await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    expect(result).toMatchObject({ output: { waiting: false } });
    expect(state.swarmPark).toBeUndefined();
    expect(backend.forkLanes).toHaveBeenCalledTimes(1);
  });
});

describe("handleSplit board keys", () => {
  it("hands each lane its swarm records and names them in its brief", async () => {
    const { backend, call, ctx, state } = setup();
    call.arguments = JSON.stringify({
      lanes: [
        { title: "Data", direction: null, weight: null, board_keys: ["collect-data"] },
        { title: "Training", direction: null, weight: null, board_keys: ["Train Model"] }
      ],
      spine_path: null
    });
    await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    const lanes = backend.forkLanes.mock.calls[0][1].lanes;
    // The backend makes each lane their owner in the step that creates it.
    expect(lanes.map((lane: { boardKeys: string[] }) => lane.boardKeys)).toEqual([["collect-data"], ["train-model"]]);
    expect(lanes[0].brief).toContain("`collect-data`");
    expect(lanes[0].brief).toContain("/project/tasks/root/shared");
  });

  it("refuses a record given to two lanes or an invalid key before starting any lane", async () => {
    const { backend, call, ctx, state } = setup();
    call.arguments = JSON.stringify({ lanes: [
      { title: "A", direction: null, weight: null, board_keys: ["data"] },
      { title: "B", direction: null, weight: null, board_keys: ["data"] }
    ], spine_path: null });
    expect(await handleSplit(backend as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("one lane") } });
    call.arguments = JSON.stringify({ lanes: [{ title: "A", direction: null, weight: null, board_keys: ["bad key!"] }], spine_path: null });
    expect(await handleSplit(backend as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("record key") } });
    expect(backend.forkLanes).not.toHaveBeenCalled();
  });

  it("inside a diverge branch, refuses board keys and leaves the shared folder out of briefs", async () => {
    const { backend, call, ctx, state } = setup();
    (ctx.swarm!.run as { withinDiverge: boolean }).withinDiverge = true;
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null, board_keys: ["data"] }], spine_path: null });
    expect(await handleSplit(backend as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("diverge") } });
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null }], spine_path: null });
    await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    expect(backend.forkLanes.mock.calls[0][1].lanes[0].brief).not.toContain("/shared");
  });
});

describe("handleSplit context option", () => {
  it("skips capturing parent history and compaction when every lane starts fresh", async () => {
    const { backend, call, ctx, state } = setup();
    state.contextUsage = { usedTokens: 250_000, maxContextTokens: 400_000, percent: 63 };
    state.conversationItems = [{ role: "user", content: "long prior turn" }, call];
    call.arguments = JSON.stringify({
      lanes: [{ title: "Scrape docs", direction: "Read the files in /tmp/docs.", weight: null, context: "fresh" }],
      spine_path: "/project/spine.md"
    });

    await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    const forkCall = backend.forkLanes.mock.calls[0]![1];
    expect(ctx.swarm!.compactForFork).not.toHaveBeenCalled();
    expect(forkCall.seed.items).toEqual([]);
    expect(forkCall.seed.capabilities.fresh).toBe(true);
    expect(forkCall.seed.capabilities.spinePath).toBe("/project/spine.md");
    expect(forkCall.crossModelSeed).toBeNull();
    expect(forkCall.lanes[0]).toMatchObject({ fresh: true, crossModel: false });
    expect(forkCall.lanes[0].brief).toContain("fresh context");
  });

  it("supports mixed fork and fresh lanes without triggering cross-model compaction for fresh lanes", async () => {
    const { backend, call, ctx, state } = setup();
    ctx.swarm!.run.router = {
      id: "router-1",
      name: "Default",
      allowReasoningEffort: false,
      models: [{ id: "fast", model: "fast-model", description: "Fast" }]
    };
    state.contextUsage = { usedTokens: 100_000, maxContextTokens: 400_000, percent: 25 };
    state.conversationItems = [{ role: "user", content: "parent context" }, call];
    call.arguments = JSON.stringify({
      lanes: [
        { title: "Deep work", direction: "Continue from our findings.", weight: null, context: "fork", model: null },
        { title: "Sweep", direction: "Run checks.", weight: null, context: "fresh", model: "fast" }
      ],
      spine_path: null
    });

    await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    const forkCall = backend.forkLanes.mock.calls[0]![1];
    expect(ctx.swarm!.compactForFork).not.toHaveBeenCalled();
    expect(forkCall.seed.items).toHaveLength(2);
    expect(forkCall.crossModelSeed).toBeNull();
    expect(forkCall.lanes[0].fresh).toBeUndefined();
    expect(forkCall.lanes[1]).toMatchObject({ fresh: true, crossModel: false });
  });

  it("returns null from prepareLaneRun for fresh split seeds so the lane uses normal setup", async () => {
    const result = await prepareLaneRun({
      contextStore: {} as never,
      taskId: "lane-1",
      seed: {
        id: "seed-1",
        envelope: { baseVersion: "fresh", baseFrames: [], deltas: [] },
        tools: { response: [], codeMode: [] },
        items: [],
        capabilities: {
          fresh: true,
          runtime: { model: "fast-model", provider: { kind: "platform", baseUrl: "https://provider" }, payload: {} },
          runToolOptions: { webSearch: false, memorySearch: false, scheduleTask: false, subtasks: false, computerUse: false, enabledSkills: [], enabledSources: [] },
          loadedToolGroups: [],
          spinePath: null
        }
      },
      messages: [],
      branchLeafMessageId: null,
      runtimeModel: "fast-model"
    });
    expect(result).toBeNull();
  });

  it("forces fresh context and rejects context: fork in agy_acp mode for split and diverge", async () => {
    const { backend, call, ctx, state } = setup();
    ctx.modelType = "agy_acp";
    state.contextUsage = { usedTokens: 250_000, maxContextTokens: 400_000, percent: 63 };
    state.conversationItems = [{ role: "user", content: "long prior turn" }, call];

    // Explicit context: "fork" is rejected before spawning any lane.
    call.arguments = JSON.stringify({
      lanes: [{ title: "Deep work", direction: "Continue.", weight: null, context: "fork" }],
      spine_path: null
    });
    expect(await handleSplit(backend as unknown as SwarmBackend, call, ctx, state)).toMatchObject({
      output: { error: expect.stringContaining("Forked lane context is disabled") }
    });
    expect(backend.forkLanes).not.toHaveBeenCalled();

    // Omitting context defaults to fresh with no parent history captured or compacted.
    call.arguments = JSON.stringify({
      lanes: [{ title: "Research", direction: "Inspect src/.", weight: null }],
      spine_path: null
    });
    await handleSplit(backend as unknown as SwarmBackend, call, ctx, state);
    const splitFork = backend.forkLanes.mock.calls[0]![1];
    expect(ctx.swarm!.compactForFork).not.toHaveBeenCalled();
    expect(splitFork.seed.items).toEqual([]);
    expect(splitFork.seed.capabilities.fresh).toBe(true);
    expect(splitFork.lanes[0]).toMatchObject({ fresh: true, crossModel: false });

    // Diverge also forces fresh lanes without capturing parent history.
    const divergeCall: ResponseFunctionToolCall = {
      id: "item-2",
      type: "function_call",
      call_id: "call-diverge",
      name: "diverge",
      arguments: JSON.stringify({
        question: "Which architecture fits best?",
        lanes: [{ title: "Option A", direction: "Event-driven" }]
      })
    };
    state.conversationItems = [{ role: "user", content: "long prior turn" }, divergeCall];
    await handleDiverge(backend as unknown as SwarmBackend, divergeCall, ctx, state);
    const divergeFork = backend.forkLanes.mock.calls[1]![1];
    expect(ctx.swarm!.compactForFork).not.toHaveBeenCalled();
    expect(divergeFork.seed.items).toEqual([]);
    expect(divergeFork.seed.capabilities.fresh).toBe(true);
    expect(divergeFork.lanes.every((lane: { fresh?: boolean }) => lane.fresh === true)).toBe(true);
    expect(divergeFork.lanes[0].brief).toContain("fresh context");

    // Tool schema omits the context field when freshOnly is enabled.
    const splitTool = buildSwarmFunctionTools("all", null, { freshOnly: true }).find((t) => t.name === "split")!;
    const laneSchema = ((splitTool.parameters as { properties: { lanes: { items: { properties: Record<string, unknown>; required: string[] } } } }).properties.lanes.items);
    expect(laneSchema.properties).not.toHaveProperty("context");
    expect(laneSchema.required).not.toContain("context");
    const divergeTool = buildSwarmFunctionTools("all", null, { freshOnly: true }).find((t) => t.name === "diverge")!;
    const divergeLaneSchema = ((divergeTool.parameters as { properties: { lanes: { items: { properties: Record<string, unknown>; required: string[] } } } }).properties.lanes.items);
    expect(divergeLaneSchema.properties).not.toHaveProperty("context");
    expect(divergeLaneSchema.required).not.toContain("context");

    // Diverge also rejects explicit context: "fork" in agy_acp mode.
    const badDivergeCall: ResponseFunctionToolCall = {
      id: "item-3",
      type: "function_call",
      call_id: "call-diverge-bad",
      name: "diverge",
      arguments: JSON.stringify({
        question: "Which architecture fits best?",
        lanes: [{ title: "Option A", direction: "Event-driven", context: "fork" }]
      })
    };
    state.conversationItems = [{ role: "user", content: "long prior turn" }, badDivergeCall];
    expect(await handleDiverge(backend as unknown as SwarmBackend, badDivergeCall, ctx, state)).toMatchObject({
      output: { error: expect.stringContaining("Forked lane context is disabled") }
    });
  });

  it("supports fresh and mixed contexts on diverge and keeps the undirected lane fresh when all requested lanes are fresh", async () => {
    const { backend, ctx, state } = setup();
    const divergeCall: ResponseFunctionToolCall = {
      id: "item-fresh-diverge",
      type: "function_call",
      call_id: "call-diverge-fresh",
      name: "diverge",
      arguments: JSON.stringify({
        question: "Propose distinct directions based on /task/brief.md.",
        lanes: [
          { title: "Subtract", direction: "Solve by removing steps.", context: "fresh" },
          { title: "Reframe", direction: "Move one layer upstream.", context: "fresh" }
        ]
      })
    };
    state.contextUsage = { usedTokens: 250_000, maxContextTokens: 400_000, percent: 63 };
    state.conversationItems = [{ role: "user", content: "long prior turn" }, divergeCall];

    await handleDiverge(backend as unknown as SwarmBackend, divergeCall, ctx, state);
    const forkCall = backend.forkLanes.mock.calls[0]![1];
    expect(ctx.swarm!.compactForFork).not.toHaveBeenCalled();
    expect(forkCall.seed.items).toEqual([]);
    expect(forkCall.seed.capabilities.fresh).toBe(true);
    expect(forkCall.lanes).toHaveLength(3);
    expect(forkCall.lanes.every((lane: { fresh?: boolean }) => lane.fresh === true)).toBe(true);
    expect(forkCall.lanes[2].brief).toContain("fresh context");

    // Mixed fork and fresh lanes keep the auto-added undirected lane forked.
    const mixedCall: ResponseFunctionToolCall = {
      ...divergeCall,
      call_id: "call-diverge-mixed",
      arguments: JSON.stringify({
        question: "Compare approaches.",
        lanes: [
          { title: "Grounded", direction: "Build from current findings.", context: "fork" },
          { title: "Outside", direction: "Borrow from another field.", context: "fresh" }
        ]
      })
    };
    state.conversationItems = [{ role: "user", content: "parent context" }, mixedCall];
    await handleDiverge(backend as unknown as SwarmBackend, mixedCall, ctx, state);
    const mixedFork = backend.forkLanes.mock.calls[1]![1];
    expect(mixedFork.seed.items).toHaveLength(2);
    expect(mixedFork.lanes[0].fresh).toBeUndefined();
    expect(mixedFork.lanes[1].fresh).toBe(true);
    expect(mixedFork.lanes[2].fresh).toBeUndefined();

    // Non-freshOnly diverge tool schema exposes the context field.
    const divergeTool = buildSwarmFunctionTools("all", null).find((t) => t.name === "diverge")!;
    const divergeLaneSchema = ((divergeTool.parameters as { properties: { lanes: { items: { properties: Record<string, unknown>; required: string[] } } } }).properties.lanes.items);
    expect(divergeLaneSchema.properties).toHaveProperty("context");
    expect(divergeLaneSchema.required).toContain("context");
  });

  it("summarizes configured swarm budgets only when enabled with at least one cap", () => {
    expect(buildSwarmBudgetSummary(normalizeAgentSwarmSettings({ budgetsEnabled: false, timeBudgetMinutes: 30 }))).toBeNull();
    expect(buildSwarmBudgetSummary(normalizeAgentSwarmSettings({ budgetsEnabled: true }))).toBeNull();
    expect(buildSwarmBudgetSummary(normalizeAgentSwarmSettings({ budgetsEnabled: true, timeBudgetMinutes: 30 })))
      .toContain("30 minutes");
    expect(buildSwarmBudgetSummary(normalizeAgentSwarmSettings({ budgetsEnabled: true, tokenBudget: 500_000, timeBudgetMinutes: 15 })))
      .toContain("500,000 weighted tokens");
  });
});
