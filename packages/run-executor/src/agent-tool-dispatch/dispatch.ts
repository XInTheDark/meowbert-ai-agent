import { recordWebSearchCall } from "../agent-swarm/activity.js";
import { deliverPlainTextAsMessage } from "./plain-text-messages.js";
import type {
  ResponseCustomToolCall,
  ResponseFunctionToolCall,
  ResponseInputItem,
  ResponseOutputMessage,
  ResponseOutputItem
} from "openai/resources/responses/responses";
import type { PlatformModelCompatibilityMode } from "@meowbert/shared";
import { parseXmlToolCalls, stripXmlToolCalls } from "@meowbert/shared";
import {
  APPLY_PATCH_TOOL_NAME,
  FINAL_RESPONSE_TOOL_NAME,
  SEND_MESSAGE_TOOL_NAME,
  STOP_TASK_TOOL_NAME,
  WAIT_TOOL_NAME
} from "../agent-tools/index.js";
import { isFunctionCallItem, toContinuityInputItem } from "../agent/utils.js";
import {
  isApplyPatchCallItem,
  isApplyPatchCustomToolCallItem,
  type ApplyPatchCall,
  type ApplyPatchCustomToolCall
} from "../agent/apply-patch.js";
import { reportUnhandledToolFailure } from "./events.js";
import { handleApplyPatch, type ApplyPatchResult } from "./handlers/apply-patch.js";
import { handleExec } from "./handlers/exec.js";
import { EXEC_TOOL_NAME } from "../code-mode/exec-tool.js";
import { handleComputerToolCall } from "./handlers/computer.js";
import { handleContextManagementV2Tool, isContextManagementV2Tool } from "./handlers/context-management-v2.js";
import { handleSkillToolCall } from "./handlers/skills.js";
import { recordHarnessToolCall } from "../agent/harness-run-state.js";
import {
  hasApplyPatchCallOutput,
  hasCustomToolOutput,
  hasFunctionCallOutput,
  recordApplyPatchCallOutput,
  recordCustomToolCallOutput,
  recordFunctionCallResult
} from "./state.js";
import { toolErrorResult, type ToolCallResult } from "./tool-call-result.js";
import { CUT_OFF_TOOL_CALL_ERROR, isCutOffFunctionCall } from "../agent/model-response-cut-off.js";
import type { ToolDispatchContext, ToolDispatchResult, ToolDispatchState } from "./types.js";
import { recordContextItems } from "../context-management-v2/window.js";
import { getHighestCallNumber, getProviderCallId, isToolCallItem } from "../context-management-v2/call-numbers.js";
import { trackRepeatedToolCall } from "./repeated-tool-calls.js";
import { MAX_PARALLEL_TOP_LEVEL_TOOL_CALLS, partitionDispatchBatches, runWithBoundedConcurrency } from "./parallel.js";
import { getErrorMessage } from "./utils.js";
import { normalizeToolArgumentsText } from "./normalize-tool-arguments.js";
import { FUNCTION_TOOL_ROUTES } from "./function-tool-routes.js";

function isCustomToolCallItem(outputItem: ResponseOutputItem): outputItem is ResponseCustomToolCall {
  return outputItem.type === "custom_tool_call"
    && typeof outputItem.call_id === "string"
    && typeof outputItem.name === "string";
}

// Nested calls arrive already normalized by dispatchNestedToolCall.
function normalizeDirectToolCall(outputItem: ResponseFunctionToolCall, ctx: ToolDispatchContext): ResponseFunctionToolCall {
  const directTool = ctx.codeModeParentCallId ? undefined : ctx.directFunctionTools?.find((tool) => tool.name === outputItem.name);
  return directTool
    ? { ...outputItem, arguments: normalizeToolArgumentsText(directTool.parameters, outputItem.arguments) }
    : outputItem;
}

/** The error for a tool this run, or this phase of it, may not call; null when the call may run. */
function rejectUnavailableToolCall(outputItem: ResponseFunctionToolCall, ctx: ToolDispatchContext): ToolCallResult | null {
  const allowed = ctx.codeModeParentCallId
    ? (ctx.codeModeTools
      ? ctx.codeModeTools.some((tool) => tool.name === outputItem.name)
      : !ctx.allowedFunctionTools || ctx.allowedFunctionTools.includes(outputItem.name))
    : (!ctx.allowedFunctionTools || ctx.allowedFunctionTools.includes(outputItem.name));
  if (!allowed) {
    if (!ctx.codeModeParentCallId && ctx.codeModeTools?.some((tool) => tool.name === outputItem.name)) {
      return toolErrorResult(`Call ${outputItem.name} inside exec via tools.${outputItem.name}(...), not directly.`);
    }
    return toolErrorResult("This tool is unavailable in the current run.");
  }
  const eligibility = ctx.completionEligibility;
  if (eligibility && ((outputItem.name === FINAL_RESPONSE_TOOL_NAME && !eligibility.finalResponse)
    || (outputItem.name === WAIT_TOOL_NAME && !eligibility.wait)
    || (outputItem.name === STOP_TASK_TOOL_NAME && !eligibility.stop))) {
    return toolErrorResult("This action is unavailable in the current run phase. Follow the latest run instructions.");
  }
  return null;
}

async function dispatchFunctionToolCall(
  rawOutputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  const outputItem = normalizeDirectToolCall(rawOutputItem, ctx);
  const rejection = rejectUnavailableToolCall(outputItem, ctx);
  if (rejection) {
    return rejection;
  }
  recordHarnessToolCall(ctx.harness, outputItem.name);
  const featureResult = ctx.features.handleToolCall(outputItem, ctx, state);
  if (featureResult) {
    return featureResult;
  }
  // Top-level context tools are handled in dispatchResponseOutput; these come from exec.
  if (ctx.contextManagementV2 && isContextManagementV2Tool(outputItem.name)) {
    return handleContextManagementV2Tool(outputItem, ctx, state)
      .catch((error: unknown) => toolErrorResult(getErrorMessage(error)));
  }
  if (outputItem.name === EXEC_TOOL_NAME) {
    return handleExec(outputItem, ctx, state, dispatchFunctionToolCall);
  }
  const handler = FUNCTION_TOOL_ROUTES.get(outputItem.name);
  if (handler) {
    return handler(outputItem, ctx, state);
  }
  return await handleComputerToolCall(outputItem, ctx, state)
    ?? await handleSkillToolCall(outputItem, ctx, state)
    ?? toolErrorResult(`Unknown tool: ${outputItem.name}`);
}

async function dispatchCustomToolCall(
  outputItem: ApplyPatchCustomToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ApplyPatchResult> {
  recordHarnessToolCall(ctx.harness, outputItem.name);
  switch (outputItem.name) {
    case APPLY_PATCH_TOOL_NAME:
      return handleApplyPatch(outputItem, ctx, state);

    default:
      throw new Error(`Unknown custom tool: ${outputItem.name}`);
  }
}

async function recordInContext(ctx: ToolDispatchContext, items: ResponseInputItem[]): Promise<void> {
  if (ctx.contextManagementV2 && items.length > 0) {
    await recordContextItems(ctx.control.context, ctx.contextManagementV2, items);
  }
}

// Records the call before it runs and clears the record once its outcome is known, so a run that
// dies or is stopped mid-call leaves a record the next run reports instead of replaying the call.
async function runRecordedToolCall<T>(
  ctx: ToolDispatchContext,
  call: { callId: string; name: string; arguments: string },
  run: () => Promise<T>
): Promise<T> {
  await ctx.control.recordToolCallStart(call);
  try {
    const result = await run();
    await ctx.control.recordToolCallResult({ callId: call.callId, output: "" });
    return result;
  } catch (error) {
    // Other failures become the call's recorded output; a cancelled run never sees one.
    if (!(error instanceof Error && (error.message === "TASK_CANCELLED" || error.message === "RUN_TIME_LIMIT_REACHED"))) {
      await ctx.control.recordToolCallResult({ callId: call.callId, output: getErrorMessage(error) });
    }
    throw error;
  }
}

function preprocessXmlToolCalls(
  outputItems: ResponseOutputItem[],
  compatibilityModes: PlatformModelCompatibilityMode[]
): ResponseOutputItem[] {
  if (!compatibilityModes.includes("parseXMLToolCalls")) {
    return outputItems;
  }

  const result: ResponseOutputItem[] = [];
  for (const item of outputItems) {
    result.push(item);
    if (item.type === "message") {
      const message = item as ResponseOutputMessage;
      if (message.content) {
        for (const part of message.content) {
          if (part.type === "output_text" && typeof part.text === "string") {
            const parsedCalls = parseXmlToolCalls(part.text);
            if (parsedCalls.length > 0) {
              // Strip XML blocks from the original text so the model doesn't see duplicates
              part.text = stripXmlToolCalls(part.text);
              // Inject synthetic function_call items
              for (const call of parsedCalls) {
                result.push({
                  type: "function_call",
                  name: call.name,
                  arguments: JSON.stringify(call.arguments),
                  call_id: `xml_${item.id ?? Date.now()}_${result.length}`,
                } as ResponseFunctionToolCall);
              }
            }
          }
        }
      }
    }
  }
  return result;
}

function hasRecordedToolOutput(item: ResponseOutputItem, state: ToolDispatchState): boolean {
  return (isApplyPatchCustomToolCallItem(item) && hasCustomToolOutput(state, item.call_id))
    || (isFunctionCallItem(item) && hasFunctionCallOutput(state, item.call_id))
    || (isApplyPatchCallItem(item) && hasApplyPatchCallOutput(state, item.call_id));
}

// Record the whole response before any tool runs, so a parallel batch is replayed as all of its
// calls followed by all of its outputs. Interleaving each output after its own call splits one
// assistant turn into several, which session-resuming proxies (e.g. Meridian) cannot match to the
// turn they returned, and they fall back to re-sending the whole conversation uncached.
async function recordResponseItems(
  items: ResponseOutputItem[],
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<void> {
  const recorded: ResponseInputItem[] = [];
  if (ctx.contextManagementV2) await assignCallNumbers(items, ctx, state);
  for (const item of items) {
    if (hasRecordedToolOutput(item, state)) {
      continue;
    }
    const isContextTool = isFunctionCallItem(item) && ctx.contextManagementV2 && isContextManagementV2Tool(item.name);
    const inputItem = isContextTool
      ? item as unknown as ResponseInputItem
      : toContinuityInputItem(item, ctx.compatibilityModes);
    if (!inputItem) {
      continue;
    }
    state.conversationItems.push(inputItem);
    state.runPersistedItems.push(inputItem);
    recorded.push(inputItem);
  }
  if (ctx.contextManagementV2 && recorded.length > 0) {
    await recordContextItems(ctx.control.context, ctx.contextManagementV2, recorded, { callNumbers: state.callNumbers });
  }
}

// Numbers each new top-level call, continuing from the highest number the task has used.
async function assignCallNumbers(items: ResponseOutputItem[], ctx: ToolDispatchContext, state: ToolDispatchState): Promise<void> {
  state.callNumbers ??= new Map();
  state.lastCallNumber ??= Math.max(await ctx.control.context.loadLastCallNumber(), getHighestCallNumber(state.conversationItems));
  for (const item of items) {
    const inputItem = item as unknown as ResponseInputItem;
    const callId = getProviderCallId(inputItem);
    if (!isToolCallItem(inputItem) || !callId || state.callNumbers.has(callId) || hasRecordedToolOutput(item, state)) continue;
    state.lastCallNumber += 1;
    state.callNumbers.set(callId, state.lastCallNumber);
  }
}

const NOTES_ONLY_ERROR = "Only the notes tools are available right now.";

// Answers a tool call that a notes-only turn may not run. Returns false for items that are not tool calls.
async function rejectOutsideNotes(item: ResponseOutputItem, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<boolean> {
  if (isApplyPatchCallItem(item)) {
    await recordInContext(ctx, recordApplyPatchCallOutput(state, item.call_id, NOTES_ONLY_ERROR, "failed"));
    return true;
  }
  if (isApplyPatchCustomToolCallItem(item) || isCustomToolCallItem(item)) {
    await recordInContext(ctx, recordCustomToolCallOutput(state, item.call_id, `Error: ${NOTES_ONLY_ERROR}`));
    return true;
  }
  if (isFunctionCallItem(item)) {
    await recordInContext(ctx, recordFunctionCallResult(state, item.call_id, item.name, toolErrorResult(NOTES_ONLY_ERROR)));
    return true;
  }
  return false;
}

/** Which kind of tool call an output item was: none, a built-in (web search, apply_patch), or a function-style call. */
type ToolCallKind = "none" | "builtin" | "function";

interface OutputItemOutcome {
  kind: ToolCallKind;
  /** The result of a function tool that ran, carrying any final response, wait, stop or pause it asked for. */
  result?: ToolCallResult;
}

/** Calls whose output was already recorded (a replayed response) count as seen and are not run again. */
function alreadyAnsweredKind(outputItem: ResponseOutputItem, state: ToolDispatchState): ToolCallKind | null {
  if (isApplyPatchCustomToolCallItem(outputItem) && hasCustomToolOutput(state, outputItem.call_id)) return "function";
  if (isFunctionCallItem(outputItem) && hasFunctionCallOutput(state, outputItem.call_id)) return "function";
  if (isApplyPatchCallItem(outputItem) && hasApplyPatchCallOutput(state, outputItem.call_id)) return "builtin";
  return null;
}

async function runContextManagementV2Call(outputItem: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<void> {
  let result: ToolCallResult;
  try {
    result = isCutOffFunctionCall(outputItem)
      ? toolErrorResult(CUT_OFF_TOOL_CALL_ERROR)
      : await handleContextManagementV2Tool(outputItem, ctx, state);
  } catch (error) {
    result = toolErrorResult(error instanceof Error ? error.message : String(error));
    console.info("[context-management-v2]", JSON.stringify({
      version: "v2",
      failureClass: error instanceof Error ? error.name : "unknown"
    }));
  }
  await recordInContext(ctx, recordFunctionCallResult(state, outputItem.call_id, outputItem.name, result));
}

async function runApplyPatchCall(outputItem: ApplyPatchCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<void> {
  let result: ApplyPatchResult;
  try {
    result = await runRecordedToolCall(
      ctx,
      { callId: outputItem.call_id, name: APPLY_PATCH_TOOL_NAME, arguments: JSON.stringify(outputItem.operation ?? null) },
      () => handleApplyPatch(outputItem, ctx, state)
    );
  } catch (error) {
    result = { output: await reportUnhandledToolFailure(APPLY_PATCH_TOOL_NAME, outputItem.call_id, ctx, error), status: "failed" };
  }
  await recordInContext(ctx, recordApplyPatchCallOutput(state, outputItem.call_id, result.output, result.status));
}

async function runApplyPatchCustomCall(outputItem: ApplyPatchCustomToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<void> {
  await ctx.assertNotCancelled();
  let output: string;
  try {
    output = (await runRecordedToolCall(
      ctx,
      { callId: outputItem.call_id, name: outputItem.name, arguments: outputItem.input },
      () => dispatchCustomToolCall(outputItem, ctx, state)
    )).output;
  } catch (error) {
    output = `Error: ${await reportUnhandledToolFailure(outputItem.name, outputItem.call_id, ctx, error)}`;
  }
  await recordInContext(ctx, recordCustomToolCallOutput(state, outputItem.call_id, output));
  await ctx.assertNotCancelled();
}

async function executeFunctionCall(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  try {
    return isCutOffFunctionCall(outputItem)
      ? toolErrorResult(CUT_OFF_TOOL_CALL_ERROR)
      : await runRecordedToolCall(
        ctx,
        { callId: outputItem.call_id, name: outputItem.name, arguments: outputItem.arguments },
        () => dispatchFunctionToolCall(outputItem, ctx, state)
      );
  } catch (error) {
    return toolErrorResult(await reportUnhandledToolFailure(outputItem.name, outputItem.call_id, ctx, error));
  }
}

async function commitFunctionCallResult(
  outputItem: ResponseFunctionToolCall,
  result: ToolCallResult,
  repeatedCallReminder: string | null,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  await recordInContext(ctx, recordFunctionCallResult(state, outputItem.call_id, outputItem.name, result));
  if (outputItem.name === SEND_MESSAGE_TOOL_NAME && state.pendingMidRunMessages?.length) {
    await ctx.publishMidRunMessages?.();
  }
  if (repeatedCallReminder) {
    const reminder = { role: "developer" as const, content: repeatedCallReminder };
    state.conversationItems.push(reminder);
    state.runPersistedItems.push(reminder);
    await recordInContext(ctx, [reminder]);
  }
  if (result.finalResponse) {
    (state.finalResponseSegments ??= []).push(result.finalResponse);
  }
  await ctx.assertNotCancelled();
  return result;
}

/** Runs a function tool call and records its result, plus a reminder when the model keeps repeating a call. */
async function runFunctionCall(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState,
  repeatedCallReminder: string | null
): Promise<ToolCallResult> {
  const result = await executeFunctionCall(outputItem, ctx, state);
  return commitFunctionCallResult(outputItem, result, repeatedCallReminder, ctx, state);
}

function applyToolCallOutcome(outcome: ToolDispatchResult, result: ToolCallResult | undefined): void {
  if (result?.finalResponse) outcome.finalResponse = result.finalResponse;
  if (result?.waitRequest) outcome.waitRequest = result.waitRequest;
  if (result?.stopRequest) outcome.stopRequest = result.stopRequest;
  if (result?.workflowPause) outcome.workflowPause = result.workflowPause;
}

async function dispatchParallelBatch(
  items: ResponseFunctionToolCall[],
  ctx: ToolDispatchContext,
  state: ToolDispatchState,
  outcome: ToolDispatchResult
): Promise<void> {
  await ctx.assertNotCancelled();
  const results = await runWithBoundedConcurrency(
    items,
    MAX_PARALLEL_TOP_LEVEL_TOOL_CALLS,
    (item) => executeFunctionCall(item, ctx, state)
  );
  outcome.sawToolCall = true;
  outcome.sawFunctionToolCall = true;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    const repeatedCallReminder = trackRepeatedToolCall(state, item.name, item.arguments);
    const result = await commitFunctionCallResult(item, results[index]!, repeatedCallReminder, ctx, state);
    applyToolCallOutcome(outcome, result);
  }
}

/** Answers one item of a model response: runs or rejects its tool call, or skips a non-call item. */
async function dispatchOutputItem(
  outputItem: ResponseOutputItem,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<OutputItemOutcome> {
  const answeredKind = alreadyAnsweredKind(outputItem, state);
  if (answeredKind) return { kind: answeredKind };

  const repeatedCallReminder = isFunctionCallItem(outputItem)
    ? trackRepeatedToolCall(state, outputItem.name, outputItem.arguments)
    : null;
  if (outputItem.type === "custom_tool_call" || outputItem.type === "web_search_call") {
    state.repeatedToolCall = undefined;
  }

  if (isFunctionCallItem(outputItem) && ctx.contextManagementV2 && isContextManagementV2Tool(outputItem.name)) {
    await runContextManagementV2Call(outputItem, ctx, state);
    return { kind: "function" };
  }
  if (ctx.notesOnly && await rejectOutsideNotes(outputItem, ctx, state)) {
    return { kind: "builtin" };
  }
  if (outputItem.type === "web_search_call") {
    if (ctx.swarm?.run.lane) recordWebSearchCall(ctx.swarm.run.activity, outputItem);
    return { kind: "builtin" };
  }
  if (isApplyPatchCallItem(outputItem)) {
    await runApplyPatchCall(outputItem, ctx, state);
    return { kind: "builtin" };
  }
  if (isApplyPatchCustomToolCallItem(outputItem)) {
    await runApplyPatchCustomCall(outputItem, ctx, state);
    return { kind: "function" };
  }
  if (isCustomToolCallItem(outputItem)) {
    if (!hasCustomToolOutput(state, outputItem.call_id)) {
      await recordInContext(ctx, recordCustomToolCallOutput(state, outputItem.call_id, `Error: Unsupported custom tool: ${outputItem.name}`));
    }
    return { kind: "function" };
  }
  if (!isFunctionCallItem(outputItem)) {
    return { kind: "none" };
  }
  return { kind: "function", result: await runFunctionCall(outputItem, ctx, state, repeatedCallReminder) };
}

export async function dispatchResponseOutput(
  outputItems: ResponseOutputItem[],
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolDispatchResult> {
  // Preprocess: parse XML tool calls from message text if compatibility mode is active
  const effectiveItems = preprocessXmlToolCalls(outputItems, ctx.compatibilityModes ?? []);

  await ctx.assertNotCancelled();
  await recordResponseItems(effectiveItems, ctx, state);
  const plainTextDelivered = await deliverPlainTextAsMessage(effectiveItems, ctx, state);
  const outcome: ToolDispatchResult = {
    sawToolCall: false,
    sawFunctionToolCall: false,
    plainTextDelivered,
    finalResponse: null,
    waitRequest: null,
    stopRequest: null,
    workflowPause: null
  };

  // Deliver updates before any blocking sibling call, retaining the provider's original
  // response order in history for replay and prompt caching.
  const isSendMessage = (item: ResponseOutputItem) => isFunctionCallItem(item) && item.name === SEND_MESSAGE_TOOL_NAME;
  const dispatchItems = [...effectiveItems.filter(isSendMessage), ...effectiveItems.filter((item) => !isSendMessage(item))];
  for (const batch of partitionDispatchBatches(dispatchItems, ctx, state)) {
    if (batch.kind === "parallel") {
      await dispatchParallelBatch(batch.items, ctx, state, outcome);
      continue;
    }
    await ctx.assertNotCancelled();
    const { kind, result } = await dispatchOutputItem(batch.item, ctx, state);
    outcome.sawToolCall ||= kind !== "none";
    outcome.sawFunctionToolCall ||= kind === "function";
    applyToolCallOutcome(outcome, result);
  }

  return outcome;
}
