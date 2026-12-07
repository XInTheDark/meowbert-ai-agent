import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { handleExec } from "./exec.js";
import { runCodeModeScript } from "../../code-mode/script-runtime.js";

vi.mock("../../code-mode/script-runtime.js", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../code-mode/script-runtime.js")>(), runCodeModeScript: vi.fn()
}));

it.each(["RUN_TIME_LIMIT_REACHED", "TASK_CANCELLED"])("preserves %s when a code-mode script is aborted", async (reason) => {
  const abort = new AbortController();
  vi.mocked(runCodeModeScript).mockImplementationOnce(async () => {
    abort.abort(new Error(reason));
    return { cancelled: true } as never;
  });
  const ctx = { cancellationSignal: abort.signal, assertNotCancelled: async () => {}, codeModeTools: [],
    taskDir: "/task", envRoot: "/project", shellEnvOverrides: {}, shellToolMaxTimeoutMs: 10_000,
    settings: { commandTimeoutMs: 1_000 }, control: { emitEvent: async () => {} }
  } as unknown as ToolDispatchContext;
  const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
  await expect(handleExec({ type: "function_call", name: "exec", call_id: "exec",
    arguments: JSON.stringify({ code: "await tools.long_work({})", summary: null, timeout_seconds: null })
  }, ctx, state, vi.fn())).rejects.toThrow(reason);
});

it("saves truncated exec logs and result overflow to task scratch", async () => {
  const scratchDir = await mkdtemp(path.join(os.tmpdir(), "exec-overflow-"));
  try {
    const bigLogs = `LOG_HEAD:${"a".repeat(12_000)}MIDDLE_MARKER${"b".repeat(12_000)}:LOG_TAIL`;
    const bigResult = { items: Array.from({ length: 1_500 }, (_, i) => `entry-${i}-${"z".repeat(16)}`) };
    vi.mocked(runCodeModeScript).mockResolvedValueOnce({
      logs: bigLogs,
      result: bigResult,
      error: null,
      timedOut: false,
      cancelled: false
    });
    const ctx = {
      assertNotCancelled: async () => {},
      codeModeTools: [],
      taskDir: "/task",
      taskScratchDir: scratchDir,
      envRoot: "/project",
      shellEnvOverrides: {},
      shellToolMaxTimeoutMs: 10_000,
      settings: { commandTimeoutMs: 1_000 },
      control: {
        emitEvent: async () => {},
        appendMessage: async () => "msg-1",
        selectBranch: async () => {}
      },
      getCurrentLeafMessageId: () => null,
      setCurrentLeafMessageId: () => {}
    } as unknown as ToolDispatchContext;
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    const outcome = await handleExec({
      type: "function_call",
      name: "exec",
      call_id: "exec-1",
      arguments: JSON.stringify({ code: "return true;", script_path: null, inputs: null, summary: null, timeout_seconds: null })
    }, ctx, state, vi.fn());

    const output = outcome.output as { logs: string; result: string };
    const logMatch = /saved to \$TASK_SCRATCH_DIR\/(shell-output\/[^\]]+-exec-logs\.txt)\]/.exec(output.logs);
    const resultMatch = /saved to \$TASK_SCRATCH_DIR\/(shell-output\/[^\]]+-exec-result\.json)\]/.exec(output.result);
    expect(logMatch).not.toBeNull();
    expect(resultMatch).not.toBeNull();
    expect(output.logs).not.toContain("MIDDLE_MARKER");
    expect(await readFile(path.join(scratchDir, logMatch![1]!), "utf8")).toBe(bigLogs);
    expect(await readFile(path.join(scratchDir, resultMatch![1]!), "utf8")).toBe(JSON.stringify(bigResult));

    const bigStringResult = `STR_HEAD\n${"x".repeat(25_000)}\nSTR_TAIL`;
    vi.mocked(runCodeModeScript).mockResolvedValueOnce({
      logs: "",
      result: bigStringResult,
      error: null,
      timedOut: false,
      cancelled: false
    });
    const stringOutcome = await handleExec({
      type: "function_call",
      name: "exec",
      call_id: "exec-2",
      arguments: JSON.stringify({ code: "return '';", script_path: null, inputs: null, summary: null, timeout_seconds: null })
    }, ctx, state, vi.fn());
    const stringOutput = stringOutcome.output as { result: string };
    const stringMatch = /saved to \$TASK_SCRATCH_DIR\/(shell-output\/[^\]]+-exec-result\.txt)\]/.exec(stringOutput.result);
    expect(stringMatch).not.toBeNull();
    expect(await readFile(path.join(scratchDir, stringMatch![1]!), "utf8")).toBe(bigStringResult);
  } finally {
    await rm(scratchDir, { recursive: true, force: true });
  }
});
