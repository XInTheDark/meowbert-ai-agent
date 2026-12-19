import fsPromises from "node:fs/promises";
import path from "node:path";
import { APPLY_PATCH_TOOL_NAME } from "../../agent-tools/index.js";
import { fromSandboxPath } from "@meowbert/shared/docker-sandbox";
import {
  applyPatchOperationToWorkspace,
  formatApplyPatchOperationSummary,
  applyPatchFunctionToolArgumentsSchema,
  parseApplyPatchDocument,
  type ApplyPatchCall,
  type ApplyPatchCustomToolCall,
  type ApplyPatchFunctionToolCall,
  type ApplyPatchOperation
} from "../../agent/apply-patch.js";
import { resolveApplyPatchWritableRoots } from "../../agent/task-write-scope.js";
import { recordFilesWritten } from "../../agent-swarm/activity.js";
import { canWriteSwarmShared, swarmSharedRootPath } from "../../agent-swarm/run-context.js";
import { appendToolMessage } from "../events.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { serializeTextToolOutput } from "../state.js";
import { rethrowIfTaskCancelled } from "../utils.js";

// apply_patch reaches the model as a function, custom or native call; dispatch records the text in
// the output item that matches, with the status native calls carry.
export interface ApplyPatchResult {
  output: string;
  status: "completed" | "failed";
}

interface ApplyPatchInvocation {
  callId: string;
  inputLabel: string;
  inputText: string;
  operations: ApplyPatchOperation[];
  rawItem: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall;
}

function isNativeApplyPatchCall(
  value: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall
): value is ApplyPatchCall {
  return value.type === "apply_patch_call";
}

function isFunctionApplyPatchCall(
  value: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall
): value is ApplyPatchFunctionToolCall {
  return value.type === "function_call";
}

function parseFunctionPatchArguments(outputItem: ApplyPatchFunctionToolCall): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(outputItem.arguments);
  } catch {
    throw new Error("apply_patch arguments are not valid JSON");
  }

  const validated = applyPatchFunctionToolArgumentsSchema.safeParse(parsed);
  if (!validated.success) {
    const details = validated.error.issues.map((issue) => issue.message).join("; ");
    throw new Error(`apply_patch arguments are invalid: ${details}`);
  }

  return validated.data.patch;
}

function buildApplyPatchInvocation(
  outputItem: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall
): ApplyPatchInvocation {
  if (isNativeApplyPatchCall(outputItem)) {
    return {
      callId: outputItem.call_id,
      inputLabel: "Operation",
      inputText: formatApplyPatchOperationSummary(outputItem.operation),
      operations: [outputItem.operation],
      rawItem: outputItem
    };
  }

  const patch = isFunctionApplyPatchCall(outputItem)
    ? parseFunctionPatchArguments(outputItem)
    : outputItem.input;
  const operations = parseApplyPatchDocument(patch);
  return {
    callId: outputItem.call_id,
    inputLabel: "Patch",
    inputText: operations.map((operation) => formatApplyPatchOperationSummary(operation)).join("\n"),
    operations,
    rawItem: outputItem
  };
}

function buildApplyPatchMessageResponseItems(
  outputItem: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall,
  callId: string,
  status: "completed" | "failed",
  contextAwareOutput: string
): Record<string, unknown> {
  if (isNativeApplyPatchCall(outputItem)) {
    return {
      response_apply_patch_call: outputItem,
      response_apply_patch_output: {
        call_id: callId,
        status,
        output: contextAwareOutput
      }
    };
  }

  if (isFunctionApplyPatchCall(outputItem)) {
    return {
      response_function_call: {
        call_id: outputItem.call_id,
        name: outputItem.name,
        arguments: outputItem.arguments
      },
      response_function_output: {
        call_id: outputItem.call_id,
        output: contextAwareOutput
      }
    };
  }

  return {
    response_custom_tool_call: {
      call_id: outputItem.call_id,
      name: outputItem.name,
      input: outputItem.input
    },
    response_custom_tool_output: {
      call_id: outputItem.call_id,
      output: contextAwareOutput
    }
  };
}


// Nothing creates the swarm's shared folder ahead of time, and a writable root must exist, so the
// first patch into it creates it. Only a patch that touches the folder pays for the call.
async function ensureSharedRootForPatch(sharedRoot: string, taskDir: string, operations: Array<{ path: string; move_to?: unknown }>): Promise<void> {
  const inShared = (target: string) => {
    const relative = path.relative(sharedRoot, path.resolve(taskDir, fromSandboxPath(target)));
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  };
  const touches = operations.some((operation) => inShared(operation.path)
    || (typeof operation.move_to === "string" && inShared(operation.move_to)));
  // If it can't be created, the patch fails with the usual write error.
  if (touches) await fsPromises.mkdir(sharedRoot, { recursive: true }).catch(() => undefined);
}
export async function handleApplyPatch(
  outputItem: ApplyPatchCall | ApplyPatchCustomToolCall | ApplyPatchFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ApplyPatchResult> {
  await ctx.assertNotCancelled();
  const invocation = buildApplyPatchInvocation(outputItem);
  const step = state.commandStep;
  state.commandStep += 1;
  const startedAtMs = Date.now();

  await ctx.control.emitEvent("command_start", {
    step,
    callId: invocation.callId,
    tool: APPLY_PATCH_TOOL_NAME,
    inputLabel: invocation.inputLabel,
    inputText: invocation.inputText
  });

  const outputs: string[] = [];
  const absolutePaths: string[] = [];
  // Swarm lanes write in their own lane directory; split lanes also in the swarm's shared folder.
  const sharedRoot = ctx.swarm?.run.lane && canWriteSwarmShared(ctx.swarm.run)
    ? path.resolve(ctx.envRoot, swarmSharedRootPath(ctx.swarm.run.rootTaskPath))
    : null;
  if (sharedRoot) await ensureSharedRootForPatch(sharedRoot, ctx.taskDir, invocation.operations);
  const mountedHostFolderPaths = (ctx.hostFolders ?? [])
    .filter((folder) => folder.status === "mounted" && path.isAbsolute(folder.hostPath))
    .map((folder) => folder.hostPath);
  const writableRoots = ctx.swarm?.run.lane
    ? [ctx.taskDir, ctx.taskScratchDir, ...(sharedRoot ? [sharedRoot] : []), ...(!ctx.readOnly ? mountedHostFolderPaths : [])]
    : resolveApplyPatchWritableRoots({
      taskDir: ctx.taskDir,
      taskScratchDir: ctx.taskScratchDir,
      envRoot: ctx.envRoot,
      workspaceRoot: ctx.workspaceRoot,
      workspaceRootIsStorageUnit: ctx.workspaceRootIsStorageUnit,
      hostFolderPaths: mountedHostFolderPaths,
      readOnly: ctx.readOnly
    });

  try {
    for (const operation of invocation.operations) {
      await ctx.assertNotCancelled();
      const result = await applyPatchOperationToWorkspace({
        operation: { ...operation, path: fromSandboxPath(operation.path),
          ...("move_to" in operation && typeof operation.move_to === "string" ? { move_to: fromSandboxPath(operation.move_to) } : {}) },
        baseDir: ctx.taskDir,
        writableRoots
      });
      outputs.push(result.output);
      absolutePaths.push(result.absolutePath);
    }

    const outputText = outputs.join("\n");
    if (ctx.swarm?.run.lane) recordFilesWritten(ctx.swarm.run.activity, absolutePaths);
    const contextAwareOutput = serializeTextToolOutput(outputText, state);
    const durationMs = Date.now() - startedAtMs;

    await appendToolMessage(ctx, {
      tool: APPLY_PATCH_TOOL_NAME,
      callId: invocation.callId,
      step,
      inputLabel: invocation.inputLabel,
      inputText: invocation.inputText,
      durationMs,
      operationCount: invocation.operations.length,
      paths: invocation.operations.map((operation) => operation.path),
      absolutePaths,
      stdout: outputText,
      ...buildApplyPatchMessageResponseItems(outputItem, invocation.callId, "completed", contextAwareOutput)
    });

    await ctx.control.emitEvent("command_end", {
      step,
      callId: invocation.callId,
      tool: APPLY_PATCH_TOOL_NAME,
      durationMs,
      operationCount: invocation.operations.length,
      paths: invocation.operations.map((operation) => operation.path),
      absolutePaths
    });
    return { output: outputText, status: "completed" };
  } catch (error) {
    rethrowIfTaskCancelled(error);
    const message = error instanceof Error ? error.message : String(error);
    const failureText = outputs.length > 0
      ? `${outputs.join("\n")}\nError: ${message}`
      : `Error: ${message}`;
    const contextAwareFailure = serializeTextToolOutput(failureText, state);
    const durationMs = Date.now() - startedAtMs;

    await appendToolMessage(ctx, {
      tool: APPLY_PATCH_TOOL_NAME,
      callId: invocation.callId,
      step,
      inputLabel: invocation.inputLabel,
      inputText: invocation.inputText,
      durationMs,
      operationCount: invocation.operations.length,
      paths: invocation.operations.map((operation) => operation.path),
      absolutePaths,
      stdout: outputs.join("\n"),
      error: message,
      ...buildApplyPatchMessageResponseItems(outputItem, invocation.callId, "failed", contextAwareFailure)
    });

    await ctx.control.emitEvent("command_end", {
      step,
      callId: invocation.callId,
      tool: APPLY_PATCH_TOOL_NAME,
      durationMs,
      operationCount: invocation.operations.length,
      paths: invocation.operations.map((operation) => operation.path),
      absolutePaths,
      error: message
    });
    await ctx.control.emitEvent("error", {
      message,
      step,
      callId: invocation.callId,
      tool: APPLY_PATCH_TOOL_NAME
    });
    return { output: failureText, status: "failed" };
  }
}
