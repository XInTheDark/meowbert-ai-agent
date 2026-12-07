import path from "node:path";
import type { ResponseFunctionToolCall, ResponseInputItem } from "openai/resources/responses/responses";
import { SHELL_OUTPUT_DIRNAME, isOutputOverWindow, saveShellOutputFile, windowShellOutput } from "@meowbert/shared";
import {
  RUN_SHELL_DEFAULT_OUTPUT_LIMIT_END_CHARS,
  RUN_SHELL_DEFAULT_OUTPUT_LIMIT_START_CHARS
} from "../../agent-tools/index.js";
import { parseToolArguments } from "../../agent/utils.js";
import { EXEC_TOOL_NAME, execArgumentsSchema, type ExecArguments } from "../../code-mode/exec-tool.js";
import { saveFailedExecPayload } from "../../code-mode/failed-exec-store.js";
import { dispatchNestedToolCall, type NestedToolDispatcher } from "../../code-mode/nested-dispatch.js";
import { readExecScriptFile } from "../../code-mode/script-file.js";
import { runCodeModeScript } from "../../code-mode/script-runtime.js";
import { buildShellEnvironment } from "../../runtime/shell.js";
import { finishBuiltinToolFailure, finishBuiltinToolSuccess, startBuiltinToolExecution } from "../events.js";
import { toolErrorResult, type ToolCallResult } from "../tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { getErrorMessage, normalizeToolEventText } from "../utils.js";

const SUMMARY_MAX_CHARS = 160;
const EXEC_OUTPUT_WINDOW = {
  head: RUN_SHELL_DEFAULT_OUTPUT_LIMIT_START_CHARS,
  tail: RUN_SHELL_DEFAULT_OUTPUT_LIMIT_END_CHARS
};

// The summary is one line in the activity view; keep it that way whatever the model sends.
function normalizeSummary(summary: string | null | undefined): string | null {
  const line = normalizeToolEventText(summary?.replace(/\s+/g, " "));
  return line && line.length > SUMMARY_MAX_CHARS ? `${line.slice(0, SUMMARY_MAX_CHARS - 1)}…` : line;
}

// Output past the window is saved in task scratch so the agent can read the omitted middle.
async function presentExecOutputText(input: {
  ctx: ToolDispatchContext;
  step: number;
  kind: "logs" | "result";
  extension: "txt" | "json";
  text: string;
}): Promise<string> {
  if (!isOutputOverWindow(input.text.length, EXEC_OUTPUT_WINDOW)) {
    return input.text;
  }
  const name = `${Date.now().toString(36)}-step${input.step}-exec-${input.kind}.${input.extension}`;
  const savedTo = input.ctx.taskScratchDir
    ? await saveShellOutputFile({
        dir: path.join(input.ctx.taskScratchDir, SHELL_OUTPUT_DIRNAME),
        name,
        text: input.text
      }).then(() => `$TASK_SCRATCH_DIR/${SHELL_OUTPUT_DIRNAME}/${name}`, () => null)
    : null;
  return windowShellOutput(input.text, input.text.length, EXEC_OUTPUT_WINDOW, savedTo);
}

async function presentExecResult(input: {
  ctx: ToolDispatchContext;
  step: number;
  result: unknown;
}): Promise<unknown> {
  if (typeof input.result === "string") {
    return presentExecOutputText({
      ctx: input.ctx,
      step: input.step,
      kind: "result",
      extension: "txt",
      text: input.result
    });
  }
  const serialized = JSON.stringify(input.result);
  if (serialized === undefined || !isOutputOverWindow(serialized.length, EXEC_OUTPUT_WINDOW)) {
    return input.result;
  }
  return presentExecOutputText({
    ctx: input.ctx,
    step: input.step,
    kind: "result",
    extension: "json",
    text: serialized
  });
}

// Names the files behind shown images and PDFs, in the order they follow exec's output.
function readShownFilePath(result: ToolCallResult): string | null {
  if (!result.shownItems?.length || !result.output || typeof result.output !== "object") return null;
  const filePath = (result.output as { file_path?: unknown }).file_path;
  return typeof filePath === "string" ? filePath : null;
}

function resolveTimeoutMs(timeoutSeconds: number | null | undefined, ctx: ToolDispatchContext): number {
  const requestedMs = timeoutSeconds == null ? ctx.settings.commandTimeoutMs : timeoutSeconds * 1000;
  return Math.max(1_000, Math.min(requestedMs, ctx.shellToolMaxTimeoutMs));
}

function buildInputsMap(entries: ExecArguments["inputs"]): Record<string, string> {
  if (!entries || entries.length === 0) return {};
  return Object.fromEntries(entries.map((entry) => [entry.name, entry.value]));
}

async function finishExecResult(input: {
  ctx: ToolDispatchContext;
  execution: Awaited<ReturnType<typeof startBuiltinToolExecution>>;
  script: Awaited<ReturnType<typeof runCodeModeScript>>;
  code: string;
  isScriptPath: boolean;
  inputsMap: Record<string, string>;
  toolCallCount: number;
  shownFiles: string[];
  shownItems: ResponseInputItem[];
  summaryPayload: { summary?: string };
}): Promise<ToolCallResult> {
  const savedFailure = input.script.error
    ? await saveFailedExecPayload({
        taskScratchDir: input.ctx.taskScratchDir,
        step: input.execution.step,
        inlineCode: input.isScriptPath ? null : input.code,
        inputs: input.inputsMap
      })
    : null;
  const errorText = input.script.error
    ? (savedFailure ? `${input.script.error}\n\n${savedFailure.note}` : input.script.error)
    : null;
  const logs = input.script.logs
    ? await presentExecOutputText({
        ctx: input.ctx,
        step: input.execution.step,
        kind: "logs",
        extension: "txt",
        text: input.script.logs
      })
    : undefined;
  const result = input.script.result !== undefined
    ? await presentExecResult({
        ctx: input.ctx,
        step: input.execution.step,
        result: input.script.result
      })
    : undefined;
  const output = {
    ...(logs !== undefined ? { logs } : {}),
    ...(result !== undefined ? { result } : {}),
    tool_calls: input.toolCallCount,
    ...(input.shownFiles.length > 0 ? { shown_files: input.shownFiles } : {}),
    ...(savedFailure?.scriptPath ? { saved_script_path: savedFailure.scriptPath } : {}),
    ...(savedFailure && Object.keys(savedFailure.inputPaths).length > 0 ? { saved_input_paths: savedFailure.inputPaths } : {})
  };
  const finished = errorText
    ? await finishBuiltinToolFailure(input.ctx, input.execution, errorText, { output, messagePayload: input.summaryPayload })
    : await finishBuiltinToolSuccess(input.ctx, input.execution, output, { messagePayload: input.summaryPayload });
  return { ...finished, shownItems: input.shownItems };
}

export async function handleExec(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState,
  dispatch: NestedToolDispatcher
): Promise<ToolCallResult> {
  const parsed = parseToolArguments(EXEC_TOOL_NAME, outputItem.arguments, execArgumentsSchema);
  if (!parsed.ok) return toolErrorResult(parsed.error);

  const tools = new Map((ctx.codeModeTools ?? []).map((tool) => [tool.name, tool]));
  const summary = normalizeSummary(parsed.value.summary);
  const summaryPayload = summary ? { summary } : {};
  const isScriptPath = typeof parsed.value.script_path === "string" && parsed.value.script_path.trim().length > 0;
  const execution = await startBuiltinToolExecution(ctx, state, outputItem, {
    inputLabel: isScriptPath ? "Script" : "Code",
    inputText: isScriptPath ? parsed.value.script_path!.trim() : parsed.value.code!,
    extraEventPayload: summaryPayload
  });

  const shellEnv = buildShellEnvironment(ctx.taskDir, ctx.envRoot, ctx.shellEnvOverrides);
  const inputsMap = buildInputsMap(parsed.value.inputs);
  let code = parsed.value.code ?? "";
  if (isScriptPath) {
    try {
      code = (await readExecScriptFile({ scriptPath: parsed.value.script_path!, ctx, env: shellEnv })).code;
    } catch (error) {
      return finishBuiltinToolFailure(ctx, execution, `Failed to read script_path: ${getErrorMessage(error)}`, {
        output: { tool_calls: 0 },
        messagePayload: summaryPayload
      });
    }
  }

  let toolCallCount = 0;
  let cancelledByTask = false;
  const shownItems: ResponseInputItem[] = [];
  const shownFiles: string[] = [];
  const script = await runCodeModeScript({
    code,
    toolNames: [...tools.keys()],
    env: shellEnv,
    inputs: inputsMap,
    timeoutMs: resolveTimeoutMs(parsed.value.timeout_seconds, ctx),
    signal: ctx.cancellationSignal,
    callTool: async (name, args) => {
      const tool = tools.get(name);
      if (!tool) throw new Error(`Unknown tool: ${name}`);
      toolCallCount += 1;
      try {
        const result = await dispatchNestedToolCall({ execCall: outputItem, index: toolCallCount, tool, args, ctx, state, dispatch });
        shownItems.push(...(result.shownItems ?? []));
        const shownFile = readShownFilePath(result);
        if (shownFile) shownFiles.push(shownFile);
        return result.output;
      } catch (error) {
        if (getErrorMessage(error) === "TASK_CANCELLED") cancelledByTask = true;
        throw new Error(`Tool ${name} failed: ${getErrorMessage(error)}`);
      }
    }
  });

  if (cancelledByTask || script.cancelled) {
    await ctx.assertNotCancelled();
    ctx.cancellationSignal?.throwIfAborted();
    throw new Error("TASK_CANCELLED");
  }
  await ctx.assertNotCancelled();

  return finishExecResult({ ctx, execution, script, code, isScriptPath, inputsMap, toolCallCount, shownFiles, shownItems, summaryPayload });
}
