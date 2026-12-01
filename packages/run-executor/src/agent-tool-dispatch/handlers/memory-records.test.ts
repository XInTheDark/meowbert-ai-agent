import { describe, expect, it, vi } from "vitest";
import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { handleMemorySet } from "./memory-records.js";

function setCall(scope: string): ResponseFunctionToolCall {
  return { type: "function_call", call_id: "set", name: "memory_set",
    arguments: JSON.stringify({ key: "data", scope, value: "Load the data.", pinned: true, source: "my work", link: null, owner: null }) };
}

function context(input: { memoryEnabled: boolean; lane?: { kind: string } | null; withinDiverge?: boolean } | null): ToolDispatchContext {
  return {
    memoryEnabled: input?.memoryEnabled ?? false,
    readOnly: false,
    assertNotCancelled: vi.fn(),
    swarm: input && "lane" in input ? { run: { lane: input.lane, withinDiverge: input.withinDiverge ?? false } } : null
  } as unknown as ToolDispatchContext;
}

describe("memory_set availability", () => {
  it("is refused without Memory outside an Agent Swarm", async () => {
    expect(await handleMemorySet(setCall("project"), context({ memoryEnabled: false }), {} as ToolDispatchState))
      .toMatchObject({ output: { error: expect.stringContaining("Memory is disabled") } });
  });

  it("lets check lanes and diverge answers read swarm records but not change them", async () => {
    for (const ctx of [context({ memoryEnabled: false, lane: { kind: "check" } }), context({ memoryEnabled: false, lane: { kind: "split" }, withinDiverge: true })]) {
      expect(await handleMemorySet(setCall("swarm"), ctx, {} as ToolDispatchState))
        .toMatchObject({ output: { error: expect.stringContaining("not change them") } });
    }
  });
});
