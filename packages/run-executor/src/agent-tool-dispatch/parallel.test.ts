import { describe, expect, it, vi } from "vitest";
import type { ResponseOutputItem } from "openai/resources/responses/responses";
import { dispatchResponseOutput } from "./dispatch.js";
import { partitionDispatchBatches, runWithBoundedConcurrency } from "./parallel.js";
import type { ToolDispatchContext, ToolDispatchState } from "./types.js";
import { executeShellCommand } from "../runtime/shell.js";

vi.mock("../runtime/shell.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../runtime/shell.js")>(),
  executeShellCommand: vi.fn()
}));

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeContext(overrides: Partial<ToolDispatchContext> = {}): ToolDispatchContext {
  return {
    control: {
      appendMessage: async () => "msg-1",
      selectBranch: async () => {},
      emitEvent: async () => {},
      recordToolCallStart: async () => {},
      recordToolCallResult: async () => {},
      consumeCommandInterruptForStep: async () => false,
      context: {
        linkVisibleMessage: async () => {},
        loadLastCallNumber: async () => 0,
        recordItems: async () => {}
      }
    },
    settings: { commandTimeoutMs: 10_000, maxCommandOutputKb: 64, shell: "bash" },
    features: { handleToolCall: () => null, interceptFinalResponse: async () => null },
    runId: "run-1",
    taskId: "task-1",
    workspaceId: "ws-1",
    environmentId: "env-1",
    actorUserId: null,
    taskDir: "/tmp/task",
    taskScratchDir: "/tmp/scratch",
    envRoot: "/tmp/env",
    workspaceRoot: "/tmp/workspace",
    liveSyncFiles: [],
    sandbox: {} as never,
    shellEnvOverrides: {},
    shellNetworkEnabled: true,
    triggerSource: "web",
    connectorContextId: null,
    defaultTimezone: "UTC",
    runMode: "default",
    runToolOptions: {
      webSearch: false,
      memorySearch: false,
      scheduleTask: false,
      subtasks: false,
      computerUse: false,
      enabledSkills: [],
      enabledSources: []
    },
    readOnly: false,
    shellToolMaxTimeoutMs: 60_000,
    persistentRuntimeEnabled: false,
    skillsRootDir: null,
    isSkillAdmin: false,
    activeMcpConnections: new Map(),
    activeSkillTools: [],
    enableSkillById: async () => ({ doc: null, toolNames: [] }),
    getCurrentLeafMessageId: () => null,
    setCurrentLeafMessageId: () => {},
    assertNotCancelled: async () => {},
    ...overrides
  } as unknown as ToolDispatchContext;
}

describe("parallel top-level tool dispatch", () => {
  it("runs independent foreground run_shell calls concurrently across interleaved reasoning and preserves output order", async () => {
    vi.clearAllMocks();
    const firstStarted = deferred();
    const secondStarted = deferred();
    const releaseFirst = deferred();
    const order: string[] = [];

    vi.mocked(executeShellCommand).mockImplementation(async (input) => {
      order.push(`start:${input.command}`);
      if (input.command === "cmd-1") {
        firstStarted.resolve();
        await secondStarted.promise;
        await releaseFirst.promise;
      } else {
        await firstStarted.promise;
        secondStarted.resolve();
      }
      order.push(`end:${input.command}`);
      return {
        command: input.command,
        stdout: `out:${input.command}`,
        stderr: "",
        exitCode: 0,
        timedOut: false,
        aborted: false,
        cwd: "/tmp/task",
        stateReset: true
      };
    });

    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
    const items: ResponseOutputItem[] = [
      { type: "function_call", id: "fc_1", call_id: "call_1", name: "run_shell", arguments: JSON.stringify({ command: "cmd-1" }) },
      { type: "reasoning", id: "rs_1", summary: [] } as ResponseOutputItem,
      { type: "function_call", id: "fc_2", call_id: "call_2", name: "run_shell", arguments: JSON.stringify({ command: "cmd-2" }) }
    ];

    const run = dispatchResponseOutput(items, makeContext(), state);
    await secondStarted.promise;
    releaseFirst.resolve();
    const outcome = await run;

    expect(outcome.sawToolCall).toBe(true);
    expect(outcome.sawFunctionToolCall).toBe(true);
    expect(order.slice(0, 2)).toEqual(["start:cmd-1", "start:cmd-2"]);
    expect(order.slice(2)).toEqual(["end:cmd-2", "end:cmd-1"]);

    const outputs = state.conversationItems.filter((item) => item.type === "function_call_output") as Array<{ call_id: string; output: string }>;
    expect(outputs.map((item) => item.call_id)).toEqual(["call_1", "call_2"]);
    expect(JSON.parse(outputs[0]!.output)).toMatchObject({ stdout: "out:cmd-1" });
    expect(JSON.parse(outputs[1]!.output)).toMatchObject({ stdout: "out:cmd-2" });
  });

  it("keeps stateful and mutating calls as serial barriers while batching safe calls and stateless MCP skills", () => {
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
    const ctx = { notesOnly: false, contextManagementV2: null };
    const call = (call_id: string, name: string, args: Record<string, unknown> = {}): ResponseOutputItem => ({
      type: "function_call",
      id: `fc_${call_id}`,
      call_id,
      name,
      arguments: JSON.stringify(args)
    });

    const batches = partitionDispatchBatches([
      call("a", "deep_ai_search__fetch", { url: "https://a.example" }),
      call("b", "deep_ai_search__fetch", { url: "https://b.example" }),
      call("c", "run_shell", { command: "echo lock", memory_write: true }),
      call("d", "run_shell", { command: "ls" }),
      call("e", "run_shell", { command: "pwd", session_id: "s1" }),
      call("f", "browser_use__click", { selector: "#go" }),
      call("g", "browser_use__screenshot", {}),
      call("h", "final_response", { response: "done" })
    ], ctx, state);

    expect(batches).toEqual([
      { kind: "parallel", items: [expect.objectContaining({ call_id: "a" }), expect.objectContaining({ call_id: "b" })] },
      { kind: "serial", item: expect.objectContaining({ call_id: "c" }) },
      { kind: "serial", item: expect.objectContaining({ call_id: "d" }) },
      { kind: "serial", item: expect.objectContaining({ call_id: "e" }) },
      { kind: "serial", item: expect.objectContaining({ call_id: "f" }) },
      { kind: "serial", item: expect.objectContaining({ call_id: "g" }) },
      { kind: "serial", item: expect.objectContaining({ call_id: "h" }) }
    ]);
  });

  it("enforces bounded concurrency and waits for in-flight work before rethrowing cancellation", async () => {
    let active = 0;
    let peak = 0;
    const results = await runWithBoundedConcurrency([1, 2, 3, 4, 5], 2, async (item) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return item * 10;
    });
    expect(peak).toBe(2);
    expect(results).toEqual([10, 20, 30, 40, 50]);

    const slowFinished = vi.fn();
    await expect(runWithBoundedConcurrency(["cancel", "slow", "never"], 2, async (item) => {
      if (item === "cancel") throw new Error("TASK_CANCELLED");
      if (item === "slow") {
        await new Promise((resolve) => setTimeout(resolve, 15));
        slowFinished();
        return "ok";
      }
      throw new Error("should not start after error");
    })).rejects.toThrow("TASK_CANCELLED");
    expect(slowFinished).toHaveBeenCalledOnce();
  });
});
