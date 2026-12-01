import { describe, expect, it, vi } from "vitest";
import { normalizeAgentSwarmSettings } from "@meowbert/shared";
import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { createPromptEnvelope } from "../../agent/prompt-envelope.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import { createSwarmActivity } from "../activity.js";
import type { SwarmBackend } from "../backend.js";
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

describe("handleSplit board items", () => {
  const boardItem = (item: number, title: string) => ({
    item, title, status: "todo" as const, owner_id: null, owner_kind: null, owner_title: null, owner_active: false,
    detail: null, outputs: null, updated_at: "2026-12-01T00:00:00.000Z"
  });

  it("hands named items to the new lanes, marks them doing and lists them in each brief", async () => {
    const { backend, call, ctx, state } = setup();
    const board = { readBoard: vi.fn(async () => [boardItem(1, "Collect data"), boardItem(2, "Train")]), changeBoard: vi.fn(async () => []) };
    call.arguments = JSON.stringify({
      lanes: [
        { title: "Data", direction: null, weight: null, board_items: [1] },
        { title: "Training", direction: null, weight: null, board_items: [2] }
      ],
      spine_path: null
    });
    await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state);
    const lanes = backend.forkLanes.mock.calls[0][1].lanes;
    expect(lanes[0].brief).toContain("Your board items: #1 Collect data.");
    expect(lanes[0].brief).toContain("/project/tasks/root/shared");
    // Assigned by the backend in the same step that creates the lanes, not by a later board change.
    expect(lanes.map((lane: { boardItems: number[] }) => lane.boardItems)).toEqual([[1], [2]]);
    expect(board.changeBoard).not.toHaveBeenCalled();
  });

  it("refuses items that are closed or held by a running lane", async () => {
    const { backend, call, ctx, state } = setup();
    const board = { readBoard: vi.fn(async () => [
      { ...boardItem(1, "Collect data"), status: "done" as const },
      { ...boardItem(2, "Train"), status: "doing" as const, owner_id: "lane-x", owner_kind: "lane" as const, owner_title: "Lane X", owner_active: true }
    ]) };
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null, board_items: [1] }], spine_path: null });
    expect(await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("already done or dropped") } });
    call.arguments = JSON.stringify({ lanes: [{ title: "Train", direction: null, weight: null, board_items: [2] }], spine_path: null });
    expect(await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("still running") } });
    expect(backend.forkLanes).not.toHaveBeenCalled();
  });

  it("inside a diverge branch, refuses board items and leaves the shared folder out of briefs", async () => {
    const { backend, call, ctx, state } = setup();
    (ctx.swarm!.run as { withinDiverge: boolean }).withinDiverge = true;
    const board = { readBoard: vi.fn(async () => [boardItem(1, "Collect data")]) };
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null, board_items: [1] }], spine_path: null });
    expect(await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("do not use the board") } });
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null }], spine_path: null });
    await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state);
    expect(backend.forkLanes.mock.calls[0][1].lanes[0].brief).not.toContain("/shared");
  });

  it("refuses unknown or doubly assigned items before starting any lane", async () => {
    const { backend, call, ctx, state } = setup();
    const board = { readBoard: vi.fn(async () => [boardItem(1, "Collect data")]), changeBoard: vi.fn() };
    call.arguments = JSON.stringify({ lanes: [{ title: "Data", direction: null, weight: null, board_items: [1, 7] }], spine_path: null });
    expect(await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("no item #7") } });
    call.arguments = JSON.stringify({ lanes: [
      { title: "A", direction: null, weight: null, board_items: [1] },
      { title: "B", direction: null, weight: null, board_items: [1] }
    ], spine_path: null });
    expect(await handleSplit({ ...backend, ...board } as unknown as SwarmBackend, call, ctx, state)).toMatchObject({ output: { error: expect.stringContaining("one lane") } });
    expect(backend.forkLanes).not.toHaveBeenCalled();
  });
});
