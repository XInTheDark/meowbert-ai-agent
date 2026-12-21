import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resetV2ContextWindow: vi.fn(), recordContextItems: vi.fn() }));
vi.mock("./context-window.js", () => ({ resetV2ContextWindow: mocks.resetV2ContextWindow }));
vi.mock("../context-management-v2/window.js", () => ({ recordContextItems: mocks.recordContextItems }));

import { assertIdleCompactionNotExpired, runIdleCompaction } from "./idle-compaction.js";
import { StatefulSessionLostError } from "./ports/model-gateway.js";

// What every run has besides its conversation: the idle compaction mode and a model gateway.
function prepared(input: { mode?: string; hasLiveSession?: () => Promise<boolean>; signal?: AbortSignal } = {}) {
  return {
    control: { context: {} },
    snapshot: { idle_compaction_mode: input.mode ?? "full" },
    models: input.hasLiveSession ? { hasLiveSession: input.hasLiveSession } : {},
    ...(input.signal ? { cancellationMonitor: { signal: input.signal } } : {})
  };
}

describe("runIdleCompaction", () => {
  beforeEach(() => {
    mocks.resetV2ContextWindow.mockClear();
    mocks.recordContextItems.mockClear();
  });

  it("keeps the last exchange with the user, not the idle turn's own text", async () => {
    const conversationItems: unknown[] = [
      { role: "user", content: "which option?" },
      { type: "function_call", call_id: "call-1", name: "final_response", arguments: JSON.stringify({ response: "options A and B" }) }
    ];
    const execution = {
      maxRunSteps: 100,
      prepared: prepared(),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems, runPersistedItems: [] } }
    } as never;

    await runIdleCompaction(execution, async () => {
      conversationItems.push({ type: "message", role: "assistant", content: [{ type: "output_text", text: "Notes updated." }] });
    });

    expect(mocks.resetV2ContextWindow).toHaveBeenCalledWith(execution, "idle", [
      { role: "user", content: "which option?" },
      { role: "assistant", content: "options A and B" }
    ]);
  });

  it("still rolls the window over when the notes turn hits a model error", async () => {
    const conversationItems: unknown[] = [{ role: "user", content: "which option?" }];
    const runPersistedItems: unknown[] = [];
    const execution = {
      maxRunSteps: 100,
      prepared: prepared({ signal: new AbortController().signal }),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems, runPersistedItems } }
    } as never;

    const result = await runIdleCompaction(execution, async () => {
      throw new Error("502 Rate limit reached");
    });

    expect(result).toEqual({ notesTurn: "failed", errorMessage: "502 Rate limit reached" });
    expect(mocks.resetV2ContextWindow).toHaveBeenCalledWith(execution, "idle", [{ role: "user", content: "which option?" }]);
    expect(runPersistedItems).toEqual([]);
  });

  it("rolls the window over without a notes turn once no upstream session holds the conversation", async () => {
    const conversationItems: unknown[] = [{ role: "user", content: "which option?" }];
    const runPersistedItems: unknown[] = [];
    const execution = {
      maxRunSteps: 100,
      prepared: prepared({ hasLiveSession: async () => false }),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems, runPersistedItems } }
    } as never;
    const notesTurn = vi.fn(async () => undefined);

    const result = await runIdleCompaction(execution, notesTurn);

    expect(result).toEqual({ notesTurn: "skipped" });
    expect(notesTurn).not.toHaveBeenCalled();
    expect(mocks.recordContextItems).not.toHaveBeenCalled();
    expect(mocks.resetV2ContextWindow).toHaveBeenCalledWith(execution, "idle", [{ role: "user", content: "which option?" }]);
    expect(runPersistedItems).toEqual([]);
  });

  it("takes notes when the session is live, and in Standard mode whatever the session", async () => {
    const run = (input: Parameters<typeof prepared>[0]) => ({
      maxRunSteps: 100,
      prepared: prepared(input),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems: [], runPersistedItems: [] } }
    }) as never;
    const notesTurn = vi.fn(async () => undefined);

    expect(await runIdleCompaction(run({ hasLiveSession: async () => true }), notesTurn)).toEqual({ notesTurn: "completed" });
    expect(await runIdleCompaction(run({ mode: "standard", hasLiveSession: async () => false }), notesTurn))
      .toEqual({ notesTurn: "completed" });
    expect(notesTurn).toHaveBeenCalledTimes(2);
  });

  it("rolls the window over without notes when the provider finds no session for the request", async () => {
    const conversationItems: unknown[] = [{ role: "user", content: "which option?" }];
    const runPersistedItems: unknown[] = [];
    const execution = {
      maxRunSteps: 100,
      prepared: prepared({ hasLiveSession: async () => true, signal: new AbortController().signal }),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems, runPersistedItems } }
    } as never;

    const result = await runIdleCompaction(execution, async () => {
      throw new StatefulSessionLostError("No session holds this conversation.");
    });

    expect(result).toEqual({ notesTurn: "skipped" });
    expect(mocks.resetV2ContextWindow).toHaveBeenCalledWith(execution, "idle", [{ role: "user", content: "which option?" }]);
    expect(conversationItems).toEqual([{ role: "user", content: "which option?" }]);
    expect(runPersistedItems).toEqual([]);
  });

  it("records its instruction in the window before the notes turn runs", async () => {
    const conversationItems: unknown[] = [{ role: "user", content: "which option?" }];
    const execution = {
      maxRunSteps: 100,
      prepared: prepared(),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems, runPersistedItems: [] } }
    } as never;
    let recordedBeforeTurn: unknown[] = [];

    await runIdleCompaction(execution, async () => {
      recordedBeforeTurn = mocks.recordContextItems.mock.calls.flatMap((call) => call[2] as unknown[]);
    });

    expect(recordedBeforeTurn).toEqual([conversationItems[1]]);
    expect(conversationItems[1]).toMatchObject({ role: "user" });
  });

  it("does not roll the window over when the run is cancelled", async () => {
    const controller = new AbortController();
    controller.abort();
    const execution = {
      maxRunSteps: 100,
      prepared: prepared({ signal: controller.signal }),
      state: { contextManagement: { version: "v2" }, dispatchState: { conversationItems: [], runPersistedItems: [] } }
    } as never;

    await expect(runIdleCompaction(execution, async () => {
      throw new Error("TASK_CANCELLED");
    })).rejects.toThrow("TASK_CANCELLED");

    expect(mocks.resetV2ContextWindow).not.toHaveBeenCalled();
  });
});

describe("assertIdleCompactionNotExpired", () => {
  it("rejects a run that started after its deadline", () => {
    const past = new Date(Date.now() - 1_000).toISOString();
    const future = new Date(Date.now() + 60_000).toISOString();
    expect(() => assertIdleCompactionNotExpired({ idleCompactionDeadlineAt: past })).toThrow();
    expect(() => assertIdleCompactionNotExpired({ idleCompactionDeadlineAt: future })).not.toThrow();
    expect(() => assertIdleCompactionNotExpired({})).not.toThrow();
  });
});
