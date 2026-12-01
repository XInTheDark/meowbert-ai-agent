import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { FunctionTool, ResponseOutputItem } from "openai/resources/responses/responses";
import { dispatchResponseOutput, type ToolDispatchContext, type ToolDispatchState } from "@meowbert/run-executor/agent-tool-dispatch/index";
import { appendMessage } from "../agent-db/index.js";
import { emitTaskEvent } from "../runtime/events.js";
import { executeShellCommand } from "@meowbert/run-executor/runtime/shell";
import { buildResponseTools, buildRunShellFunctionTool } from "@meowbert/run-executor/agent-tools/index";
import { createTestRunControl, testExecutorSettings } from "../run-host/test-run-environment.test-fixtures.js";
import { noRunFeatures } from "@meowbert/run-executor/agent/ports/run-features";

vi.mock("../agent-db/index.js", () => ({
  appendMessage: vi.fn(async () => "msg-1"),
  consumeCommandInterruptForStep: vi.fn(async () => false),
  isCancellationRequested: async () => false
}));
vi.mock("../runtime/events.js", () => ({
  emitTaskEvent: vi.fn(async () => {})
}));
vi.mock("@meowbert/run-executor/runtime/shell", async (importOriginal) => ({
  ...await importOriginal<typeof import("@meowbert/run-executor/runtime/shell")>(),
  executeShellCommand: vi.fn(async (input: { command: string }) => ({
    command: input.command,
    stdout: input.command === "ls" ? "notes.txt\n" : `ran ${input.command}\n`,
    stderr: "",
    exitCode: 0,
    timedOut: false,
    aborted: false,
    cwd: "/tmp/task",
    stateReset: false
  }))
}));

function createContext(): ToolDispatchContext {
  return {
    control: createTestRunControl(),
    settings: testExecutorSettings,
    features: noRunFeatures,
    runId: "run-1",
    taskId: "task-1",
    workspaceId: "ws-1",
    environmentId: "env-1",
    actorUserId: null,
    taskDir: "/tmp/task",
    taskScratchDir: "/tmp/task-scratch",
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
    shellToolMaxTimeoutMs: 86_400_000,
    modelType: "openai",
    skillsRootDir: null,
    isSkillAdmin: false,
    readOnly: false,
    activeMcpConnections: new Map(),
    activeSkillTools: [],
    codeModeTools: [buildRunShellFunctionTool()],
    enableSkillById: async () => ({ doc: null, toolNames: [] }),
    getCurrentLeafMessageId: () => null,
    setCurrentLeafMessageId: () => {},
    assertNotCancelled: async () => {}
  };
}

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

function findTool(name: string): FunctionTool {
  return buildResponseTools(createContext().runToolOptions, []).find(
    (tool): tool is FunctionTool => tool.type === "function" && tool.name === name
  )!;
}

function execCall(code: string, summary: string | null | undefined = null): ResponseOutputItem[] {
  return [{
    id: "fc_exec",
    type: "function_call",
    name: "exec",
    call_id: "call_exec",
    arguments: JSON.stringify({ code, timeout_seconds: null, summary }),
    status: "completed"
  }];
}

function execOutput(state: ToolDispatchState): Record<string, unknown> {
  const item = state.conversationItems.find((entry) => entry.type === "function_call_output" && entry.call_id === "call_exec");
  return JSON.parse((item as { output: string }).output) as Record<string, unknown>;
}

describe("exec", () => {
  it("runs tools through their handlers and gives the model only the script's output", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    await dispatchResponseOutput(execCall(`
      const listing = await tools.run_shell({ command: "ls" });
      const file = listing.stdout.trim();
      const shown = await tools.run_shell({ command: "cat " + file });
      console.log(shown.stdout.trim());
    `), createContext(), state);

    expect(vi.mocked(executeShellCommand).mock.calls.map(([input]) => input.command)).toEqual(["ls", "cat notes.txt"]);
    expect(state.conversationItems.map((item) => (item as { call_id?: string }).call_id)).toEqual(["call_exec", "call_exec"]);
    expect(state.runPersistedItems).toHaveLength(2);
    expect(execOutput(state)).toMatchObject({ logs: "ran cat notes.txt", tool_calls: 2 });
    expect(state.commandStep).toBe(3);
  });

  it("marks the shown tool messages of nested calls so they are never replayed as model calls", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    await dispatchResponseOutput(execCall(`await tools.run_shell({ command: "ls" });`), createContext(), state);

    const contents = vi.mocked(appendMessage).mock.calls.map(([, , content]) => content as Record<string, unknown>);
    expect(contents.find((content) => content.tool === "run_shell")).toMatchObject({ code_mode_parent_call_id: "call_exec" });
    expect(contents.find((content) => content.tool === "exec")).not.toHaveProperty("code_mode_parent_call_id");
  });

  it("only exposes the tools offered through exec this turn", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    const result = await dispatchResponseOutput(execCall(`
      console.log(Object.keys(tools).join(","));
      await tools.final_response({ response: "done", notify: false, partial: false });
    `), createContext(), state);

    expect(result.finalResponse).toBeNull();
    expect(execOutput(state)).toMatchObject({ logs: "run_shell", error: expect.stringContaining("TypeError") });
  });

  it("shows the step summary on the live call and the stored activity as one line", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    await dispatchResponseOutput(execCall(`await tools.run_shell({ command: "ls" });`, "  Listing the\n project files "), createContext(), state);

    const execStart = vi.mocked(emitTaskEvent).mock.calls.find(([, type, payload]) => type === "command_start" && payload.tool === "exec");
    expect(execStart?.[2]).toMatchObject({ summary: "Listing the project files" });
    const contents = vi.mocked(appendMessage).mock.calls.map(([, , content]) => content as Record<string, unknown>);
    expect(contents.find((content) => content.tool === "exec")).toMatchObject({ summary: "Listing the project files" });
    expect(contents.find((content) => content.tool === "run_shell")).not.toHaveProperty("summary");
  });

  it("runs without a summary when the model leaves the key out", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };

    await dispatchResponseOutput(execCall(`await tools.run_shell({ command: "ls" });`, undefined), createContext(), state);

    expect(execOutput(state)).not.toHaveProperty("error");

    const contents = vi.mocked(appendMessage).mock.calls.map(([, , content]) => content as Record<string, unknown>);
    expect(contents.find((content) => content.tool === "exec")).not.toHaveProperty("summary");
  });

  it("shows an image loaded inside the script to the model after exec's output", async () => {
    vi.clearAllMocks();
    const taskDir = await mkdtemp(path.join(os.tmpdir(), "exec-view-image-"));
    try {
      const imagePath = path.join(taskDir, "chart.png");
      await writeFile(imagePath, ONE_PIXEL_PNG);
      const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
      const ctx = { ...createContext(), taskDir, codeModeTools: [buildRunShellFunctionTool(), findTool("view_image")] };

      await dispatchResponseOutput(execCall(`
        const viewed = await tools.view_image({ file_path: ${JSON.stringify(imagePath)} });
        console.log(viewed.file_path);
      `), ctx, state);

      expect(execOutput(state)).toMatchObject({ logs: expect.stringMatching(/chart\.png$/), tool_calls: 1 });
      expect(state.conversationItems.map((item) => item.type ?? (item as { role: string }).role)).toEqual(["function_call", "function_call_output", "user"]);
      const shown = state.conversationItems[2] as { content: Array<{ type: string; image_url?: string }> };
      expect(shown.content.find((part) => part.type === "input_image")?.image_url).toMatch(/^data:image\/png;base64,/);
      expect(state.runPersistedItems).toEqual(state.conversationItems);
    } finally {
      await rm(taskDir, { recursive: true, force: true });
    }
  });

  it("rejects direct top-level calls to code-mode-only tools with an exec hint", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
    const ctx = {
      ...createContext(),
      codeModeTools: [buildRunShellFunctionTool()],
      allowedFunctionTools: ["exec", "final_response"]
    };

    await dispatchResponseOutput([
      {
        id: "fc_direct_shell",
        type: "function_call",
        call_id: "call_direct_shell",
        name: "run_shell",
        arguments: JSON.stringify({ command: "echo hi" })
      }
    ], ctx, state);

    const output = state.conversationItems.find((item) => item.type === "function_call_output") as { output: string } | undefined;
    expect(JSON.parse(output?.output ?? "{}")).toMatchObject({
      error: "Call run_shell inside exec via tools.run_shell(...), not directly."
    });
  });

  it("passes exec inputs into the script and pipes them to run_shell stdin without JS escaping", async () => {
    vi.clearAllMocks();
    const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
    const html = "<!doctype html><script>const s = `hi ${user}`;</script>";

    await dispatchResponseOutput([{
      id: "fc_exec",
      type: "function_call",
      name: "exec",
      call_id: "call_exec",
      arguments: JSON.stringify({
        code: `return await tools.run_shell({ command: 'cat > "$TASK_DIR/index.html"', stdin: inputs.html });`,
        script_path: null,
        inputs: [{ name: "html", value: html }],
        timeout_seconds: null,
        summary: null
      }),
      status: "completed"
    }], createContext(), state);

    expect(execOutput(state)).not.toHaveProperty("error");
    expect(executeShellCommand).toHaveBeenCalledWith(expect.objectContaining({
      command: 'cat > "$TASK_DIR/index.html"',
      stdin: html
    }));
  });

  it("saves large failed exec scripts and inputs to scratch and runs a patched script via script_path", async () => {
    vi.clearAllMocks();
    const root = await mkdtemp(path.join(os.tmpdir(), "exec-failed-save-"));
    const taskDir = path.join(root, "task");
    const scratchDir = path.join(root, "scratch");
    try {
      const state: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
      const ctx = { ...createContext(), taskDir, taskScratchDir: scratchDir, envRoot: root, workspaceRoot: root };
      const largeBody = `// ${"x".repeat(600)}\nconst broken = \`unterminated\`;\nundefinedHelper();`;

      await dispatchResponseOutput([{
        id: "fc_exec",
        type: "function_call",
        name: "exec",
        call_id: "call_exec",
        arguments: JSON.stringify({
          code: largeBody,
          script_path: null,
          inputs: [{ name: "page", value: "<html>hello</html>" }],
          timeout_seconds: null,
          summary: null
        }),
        status: "completed"
      }], ctx, state);

      const failed = execOutput(state);
      expect(failed.error).toContain("Saved failed script to $TASK_SCRATCH_DIR/failed-exec/");
      expect(failed.error).toContain("Saved failed inputs: page -> $TASK_SCRATCH_DIR/failed-exec/");
      const savedScriptVarPath = failed.saved_script_path as string;
      const savedInputPaths = failed.saved_input_paths as Record<string, string>;
      expect(savedScriptVarPath).toMatch(/^\$TASK_SCRATCH_DIR\/failed-exec\/.*\.js$/);
      const savedScriptRealPath = savedScriptVarPath.replace("$TASK_SCRATCH_DIR", scratchDir);
      const savedInputRealPath = savedInputPaths.page!.replace("$TASK_SCRATCH_DIR", scratchDir);
      expect(await readFile(savedScriptRealPath, "utf8")).toBe(largeBody);
      expect(await readFile(savedInputRealPath, "utf8")).toBe("<html>hello</html>");

      // Patch the saved script on disk and re-run it via script_path.
      await writeFile(savedScriptRealPath, "return { recovered: inputs.page };", "utf8");
      const retryState: ToolDispatchState = { conversationItems: [], runPersistedItems: [], commandStep: 0 };
      await dispatchResponseOutput([{
        id: "fc_exec_retry",
        type: "function_call",
        name: "exec",
        call_id: "call_exec",
        arguments: JSON.stringify({
          code: null,
          script_path: savedScriptVarPath,
          inputs: [{ name: "page", value: "<html>patched</html>" }],
          timeout_seconds: null,
          summary: null
        }),
        status: "completed"
      }], ctx, retryState);

      expect(execOutput(retryState)).toMatchObject({ result: { recovered: "<html>patched</html>" }, tool_calls: 0 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
