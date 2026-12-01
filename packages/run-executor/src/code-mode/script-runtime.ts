import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSWASMModule
} from "quickjs-emscripten-core";
import { SEARCH_TOOLS_TOOL_NAME } from "./search-tools-tool.js";

const SCRIPT_MEMORY_LIMIT_BYTES = 64 * 1024 * 1024;
const SCRIPT_MAX_STACK_BYTES = 1024 * 1024;
const MAX_LOG_CHARS = 1_000_000;
const USER_SCRIPT_FILENAME = "exec.js";
const USER_CODE_LINE_OFFSET = 1;
const SNIPPET_MAX_LINE_CHARS = 160;
export const MAX_PARALLEL_TOOL_CALLS = 8;

export interface CodeModeScriptInput {
  code: string;
  toolNames: string[];
  // Exposed to the script as a read-only `process.env`, matching what run_shell commands see.
  env: Record<string, string>;
  // Raw UTF-8 payloads exposed as read-only `inputs.<name>` without JS parsing or escaping.
  inputs?: Record<string, string>;
  // Runs one tool call and resolves to its JSON-serializable result. Up to
  // MAX_PARALLEL_TOOL_CALLS calls may run at once.
  callTool: (name: string, args: unknown) => Promise<unknown>;
  timeoutMs: number;
  signal?: AbortSignal;
}

export interface CodeModeScriptResult {
  logs: string;
  result: unknown;
  error: string | null;
  timedOut: boolean;
  cancelled: boolean;
}

let quickJsModule: Promise<QuickJSWASMModule> | null = null;

function loadQuickJs(): Promise<QuickJSWASMModule> {
  quickJsModule ??= newQuickJSWASMModuleFromVariant(import("@jitl/quickjs-ng-wasmfile-release-sync"));
  return quickJsModule;
}

// The script sees `tools`, `console`, `process.env` and nothing else from the host. Values cross the boundary as
// JSON so no handle outlives a call. The runtime globals are evaluated separately as `<runtime>` so every
// `exec.js` frame in error stacks maps directly to the caller's code.
function buildBootstrapSource(toolNames: string[], env: Record<string, string>): string {
  return `
globalThis.process = Object.freeze({ env: Object.freeze(${JSON.stringify(env)}) });
const __format = (value) => typeof value === "string" ? value : (() => {
  try { return JSON.stringify(value, null, 2) ?? String(value); } catch { return String(value); }
})();
globalThis.console = Object.freeze(Object.fromEntries(["log", "info", "warn", "error", "debug"].map((level) => [
  level,
  (...args) => __hostLog(args.map(__format).join(" "))
])));
const __tools = Object.freeze(Object.fromEntries(${JSON.stringify(toolNames)}.map((name) => [
  name,
  async (args = {}) => JSON.parse(await __hostCallTool(name, JSON.stringify(args ?? {})))
])));
globalThis.tools = new Proxy(__tools, {
  get(target, name) {
    if (typeof name !== "string" || name in target || name === "then") return target[name];
    const similar = Object.keys(target).filter((tool) => tool.endsWith("__" + name) || tool.includes(name)).slice(0, 3);
    throw new TypeError("tools." + name + " does not exist. " + (similar.length > 0
      ? "Did you mean " + similar.map((tool) => "tools." + tool).join(", ") + "?"
      : "Look it up with ${SEARCH_TOOLS_TOOL_NAME}."));
  }
});
`;
}

// Wrapped in an async IIFE on line 1 so user code starts at line 2 (USER_CODE_LINE_OFFSET = 1) with column 1 intact.
function buildUserScriptSource(code: string): string {
  return `(async () => {\n${code}\n})().then((value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value) ?? "null"));`;
}

// Injects raw string payloads directly as QuickJS string handles so they never pass through JS syntax parsing.
function installInputsGlobal(context: QuickJSContext, inputs: Record<string, string>): void {
  const inputsHandle = context.newObject();
  try {
    for (const [key, value] of Object.entries(inputs)) {
      context.newString(value).consume((valueHandle) => {
        context.setProp(inputsHandle, key, valueHandle);
      });
    }
    context.setProp(context.global, "inputs", inputsHandle);
  } finally {
    inputsHandle.dispose();
  }
  const freeze = context.evalCode("Object.freeze(globalThis.inputs);", "<runtime>");
  if (freeze.error) freeze.error.dispose();
  else freeze.value.dispose();
}

function adjustExecStack(stack: string): string {
  return stack.replace(/\bexec\.js:(\d+)(?::(\d+))?/g, (_match, rawLine: string, rawCol?: string) => {
    const adjustedLine = Math.max(1, Number(rawLine) - USER_CODE_LINE_OFFSET);
    return rawCol ? `${USER_SCRIPT_FILENAME}:${adjustedLine}:${rawCol}` : `${USER_SCRIPT_FILENAME}:${adjustedLine}`;
  });
}

function windowLine(line: string, focusCol?: number): { text: string; caretCol?: number } {
  if (line.length <= SNIPPET_MAX_LINE_CHARS) {
    return { text: line, caretCol: focusCol };
  }
  const half = Math.floor(SNIPPET_MAX_LINE_CHARS / 2);
  const start = focusCol ? Math.max(0, Math.min(line.length - SNIPPET_MAX_LINE_CHARS, focusCol - 1 - half)) : 0;
  const end = Math.min(line.length, start + SNIPPET_MAX_LINE_CHARS);
  const prefix = start > 0 ? "…" : "";
  const suffix = end < line.length ? "…" : "";
  const caretCol = focusCol ? focusCol - start + prefix.length : undefined;
  return { text: `${prefix}${line.slice(start, end)}${suffix}`, caretCol };
}

function formatCodeSnippet(userCode: string, lineNumber: number, columnNumber?: number): string | null {
  const lines = userCode.split(/\r?\n/);
  if (lines.length === 0) return null;
  const focusLine = Math.min(Math.max(1, lineNumber), lines.length);
  const start = Math.max(1, focusLine - 1);
  const end = Math.min(lines.length, focusLine + 1);
  const gutterWidth = String(end).length;
  const out: string[] = [];
  for (let current = start; current <= end; current += 1) {
    const isTarget = current === focusLine;
    const marker = isTarget ? ">" : " ";
    const rawCol = isTarget && lineNumber === focusLine ? columnNumber : undefined;
    const { text, caretCol } = windowLine(lines[current - 1] ?? "", rawCol);
    out.push(`${marker} ${String(current).padStart(gutterWidth, " ")} | ${text}`);
    if (caretCol && caretCol >= 1) {
      out.push(`  ${" ".repeat(gutterWidth)} | ${" ".repeat(caretCol - 1)}^`);
    }
  }
  return out.join("\n");
}

function describeError(context: QuickJSContext, handle: QuickJSHandle, userCode: string): string {
  const value = context.dump(handle) as unknown;
  if (value && typeof value === "object") {
    const record = value as { name?: unknown; message?: unknown; stack?: unknown };
    const head = `${typeof record.name === "string" ? record.name : "Error"}: ${String(record.message ?? "")}`;
    const rawStack = typeof record.stack === "string" ? record.stack.trim() : "";
    if (!rawStack) return head;
    const adjustedStack = adjustExecStack(rawStack);
    const location = adjustedStack.match(/\bexec\.js:(\d+)(?::(\d+))?/);
    const snippet = location
      ? formatCodeSnippet(userCode, Number(location[1]), location[2] ? Number(location[2]) : undefined)
      : null;
    return snippet ? `${head}\n${adjustedStack}\n\n${snippet}` : `${head}\n${adjustedStack}`;
  }
  return String(value);
}

class ScriptHost {
  private readonly logParts: string[] = [];
  private logChars = 0;
  private droppedLogChars = 0;
  private readonly inFlight = new Set<Promise<void>>();
  private readonly waiting: Array<() => void> = [];
  private disposed = false;
  private stopped = false;

  constructor(
    private readonly runtime: QuickJSRuntime,
    private readonly context: QuickJSContext,
    private readonly input: CodeModeScriptInput
  ) {}

  install(): void {
    this.context.newFunction("__hostLog", (lineHandle) => {
      this.appendLog(this.context.getString(lineHandle));
    }).consume((fn) => this.context.setProp(this.context.global, "__hostLog", fn));

    this.context.newFunction("__hostCallTool", (nameHandle, argsHandle) => {
      const name = this.context.getString(nameHandle);
      const argsJson = this.context.getString(argsHandle);
      const deferred = this.context.newPromise();
      this.enqueueCall(name, argsJson, (resultJson, errorMessage) => {
        if (this.disposed) return;
        const handle = errorMessage === null ? this.context.newString(resultJson) : this.context.newError(errorMessage);
        if (errorMessage === null) deferred.resolve(handle);
        else deferred.reject(handle);
        handle.dispose();
        this.runtime.executePendingJobs();
      });
      return deferred.handle;
    }).consume((fn) => this.context.setProp(this.context.global, "__hostCallTool", fn));
  }

  // Stops new tool calls and waits for those in flight, so nothing runs after the script ends.
  async stop(): Promise<void> {
    this.stopped = true;
    this.waiting.splice(0).forEach((start) => start());
    await Promise.all(this.inFlight);
  }

  markDisposed(): void {
    this.disposed = true;
  }

  get logs(): string {
    const text = this.logParts.join("\n");
    return this.droppedLogChars > 0 ? `${text}\n… ${this.droppedLogChars} more log characters dropped` : text;
  }

  private appendLog(line: string): void {
    if (this.logChars >= MAX_LOG_CHARS) {
      this.droppedLogChars += line.length;
      return;
    }
    this.logParts.push(line);
    this.logChars += line.length + 1;
  }

  private enqueueCall(name: string, argsJson: string, settle: (resultJson: string, error: string | null) => void): void {
    const run = async () => {
      if (this.stopped) {
        settle("", "exec stopped before this tool call could run.");
        return;
      }
      try {
        const result = await this.input.callTool(name, JSON.parse(argsJson) as unknown);
        settle(JSON.stringify(result ?? null), null);
      } catch (error) {
        settle("", error instanceof Error ? error.message : String(error));
      }
    };
    const start = () => {
      const call = run().finally(() => {
        this.inFlight.delete(call);
        this.waiting.shift()?.();
      });
      this.inFlight.add(call);
    };
    if (this.inFlight.size < MAX_PARALLEL_TOOL_CALLS) start();
    else this.waiting.push(start);
  }
}

function waitForStop(timeoutMs: number, signal: AbortSignal | undefined): { promise: Promise<"timeout" | "cancelled">; clear: () => void } {
  let timer: NodeJS.Timeout | undefined;
  let onAbort: (() => void) | undefined;
  const promise = new Promise<"timeout" | "cancelled">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), timeoutMs);
    if (signal?.aborted) {
      resolve("cancelled");
      return;
    }
    onAbort = () => resolve("cancelled");
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  return {
    promise,
    clear: () => {
      clearTimeout(timer);
      if (onAbort) signal?.removeEventListener("abort", onAbort);
    }
  };
}

async function settleScript(
  runtime: QuickJSRuntime,
  context: QuickJSContext,
  promiseHandle: QuickJSHandle,
  userCode: string,
  stop: Promise<"timeout" | "cancelled">
): Promise<{ result: unknown; error: string | null } | "timeout" | "cancelled"> {
  const resolved = context.resolvePromise(promiseHandle);
  // resolvePromise subscribes inside the VM; run that job now in case the script already settled.
  runtime.executePendingJobs();
  const settled = resolved.then((outcome) => {
    if (outcome.error) {
      const error = describeError(context, outcome.error, userCode);
      outcome.error.dispose();
      return { result: undefined, error };
    }
    const result = context.dump(outcome.value) as unknown;
    outcome.value.dispose();
    return { result, error: null };
  });
  return Promise.race([settled, stop]);
}

export async function runCodeModeScript(input: CodeModeScriptInput): Promise<CodeModeScriptResult> {
  const quickJs = await loadQuickJs();
  const runtime = quickJs.newRuntime();
  const deadline = Date.now() + input.timeoutMs;
  runtime.setMemoryLimit(SCRIPT_MEMORY_LIMIT_BYTES);
  runtime.setMaxStackSize(SCRIPT_MAX_STACK_BYTES);
  runtime.setInterruptHandler(() => Date.now() > deadline || input.signal?.aborted === true);

  const context = runtime.newContext();
  const host = new ScriptHost(runtime, context, input);
  const stop = waitForStop(input.timeoutMs, input.signal);
  let outcome: { result: unknown; error: string | null } | "timeout" | "cancelled";
  try {
    host.install();
    installInputsGlobal(context, input.inputs ?? {});
    const bootstrap = context.evalCode(buildBootstrapSource(input.toolNames, input.env), "<runtime>");
    if (bootstrap.error) {
      outcome = { result: undefined, error: describeError(context, bootstrap.error, input.code) };
      bootstrap.error.dispose();
    } else {
      bootstrap.value.dispose();
      const evaluation = context.evalCode(buildUserScriptSource(input.code), USER_SCRIPT_FILENAME);
      if (evaluation.error) {
        outcome = { result: undefined, error: describeError(context, evaluation.error, input.code) };
        evaluation.error.dispose();
      } else {
        outcome = await evaluation.value.consume((promiseHandle) => settleScript(runtime, context, promiseHandle, input.code, stop.promise));
      }
    }
  } finally {
    stop.clear();
    await host.stop();
    host.markDisposed();
    // Freed even when setup throws, so a failed run never leaks its VM.
    disposeQuietly(context, runtime);
  }

  const logs = host.logs;
  const timedOut = outcome === "timeout" || (typeof outcome === "object" && outcome.error?.includes("interrupted") === true && Date.now() > deadline);
  const cancelled = outcome === "cancelled" || input.signal?.aborted === true;
  if (typeof outcome === "object" && !timedOut && !cancelled) {
    return { logs, result: outcome.result, error: outcome.error, timedOut: false, cancelled: false };
  }
  return {
    logs,
    result: undefined,
    error: cancelled ? "exec was cancelled." : `exec timed out after ${Math.round(input.timeoutMs / 1000)}s.`,
    timedOut: !cancelled,
    cancelled
  };
}

// A script stopped mid-await still owns promise handles inside the VM; the release build frees the
// whole runtime regardless, so a failed leak check here is not worth surfacing to the agent.
function disposeQuietly(context: QuickJSContext, runtime: QuickJSRuntime): void {
  try {
    context.dispose();
    runtime.dispose();
  } catch {
    // Ignore leak assertions from an interrupted script.
  }
}
