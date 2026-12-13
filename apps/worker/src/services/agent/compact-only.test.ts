import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resetV2ContextWindow: vi.fn()
}));
const { resetV2ContextWindow } = mocks;

vi.mock("@meowbert/run-executor/agent/context-window", () => ({ resetV2ContextWindow: mocks.resetV2ContextWindow }));

import { maybeHandleCompactOnlyRun } from "@meowbert/run-executor/agent/compact-only";
import { createFakeRunControl, type FakeRunControl } from "../run-host/test-run-environment.test-fixtures.js";

let control: FakeRunControl;

function buildExecution(restoreStatus?: "awaiting_input" | "succeeded" | "failed" | "cancelled") {
  return {
    job: {
      mode: "compact_only",
      taskId: "task-1",
      runId: "run-1",
      restoreStatus
    },
    manualClearItems: null,
    prepared: {
      control,
      models: {},
      supportsNativeCompaction: false,
      runtimeModel: "model",
      snapshot: {
        compaction_backend: "native",
        model_request_timeout_ms: 1,
        platform_model_metadata: {}
      },
      maxContextTokens: 100
    },
    runTiming: {
      runAbortSignal: new AbortController().signal
    },
    systemPrompt: "system",
    state: {
      currentLeafMessageId: "leaf-1",
      dispatchState: {
        conversationItems: [],
        runPersistedItems: []
      },
      contextManagement: { version: "v2" }
    }
  } as never;
}

describe("maybeHandleCompactOnlyRun", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    control = createFakeRunControl();
  });

  it("restores the task status that existed before compaction", async () => {
    await expect(maybeHandleCompactOnlyRun(buildExecution("succeeded"))).resolves.toBe(true);

    expect(control.complete).toHaveBeenCalledWith({ kind: "status", status: "succeeded" });
  });

  it("keeps the historical awaiting-input fallback for old compaction jobs", async () => {
    await maybeHandleCompactOnlyRun(buildExecution());

    expect(control.complete).toHaveBeenCalledWith({ kind: "status", status: "awaiting_input" });
  });

  it("rolls manual compaction into a fresh context window", async () => {
    const execution = buildExecution("succeeded") as any;
    execution.state.contextManagement = {
      version: "v2",
      taskId: "task-1",
      firstWindowId: "window-1",
      windowId: "window-1",
      contextNodeId: "node-1",
      previousWindowId: null,
      branchLeafMessageId: "leaf-1",
      reminderSent: false,
      pendingReset: false,
      recoveryPhase: "normal"
    };
    execution.state.dispatchState.conversationItems = [
      { role: "user", content: "request" },
      { type: "function_call", call_id: "call-1", name: "final_response", arguments: JSON.stringify({ response: "answer" }) }
    ];

    await expect(maybeHandleCompactOnlyRun(execution)).resolves.toBe(true);

    expect(resetV2ContextWindow).toHaveBeenCalledWith(execution, "manual", [
      { role: "user", content: "request" },
      { role: "assistant", content: "answer" }
    ]);
  });

  it("seeds a fresh window from the prepared visible history", async () => {
    const execution = buildExecution("succeeded") as any;
    execution.job.contextAction = "clear";
    execution.prepared.maxContextTokens = 1000;
    execution.manualClearItems = [
      { role: "user", content: "request" },
      { type: "reasoning", encrypted_content: "secret" },
      { type: "function_call", call_id: "call-1", name: "run_shell", arguments: "{}" },
      { type: "function_call_output", call_id: "call-1", output: "done" }
    ];

    await expect(maybeHandleCompactOnlyRun(execution)).resolves.toBe(true);

    expect(resetV2ContextWindow).toHaveBeenCalledWith(execution, "manual_clear", [
      { role: "user", content: "request" },
      { type: "function_call", call_id: "call-1", name: "run_shell", arguments: "{}" },
      { type: "function_call_output", call_id: "call-1", output: "done" }
    ]);
  });
});
