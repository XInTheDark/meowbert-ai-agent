import { handleHostShell } from "./handlers/host-shell.js";
import { handleSearchWeb } from "./handlers/web-search.js";
import { READ_TASK_EVIDENCE_TOOL_NAME } from "../agent-tools/memory-evidence.js";
import { handleReadTaskEvidence } from "./handlers/memory-evidence.js";
import { MEMORY_QUERY_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_SET_TOOL_NAME } from "../agent-tools/memory-records.js";
import { handleMemoryQuery, handleMemoryRetire, handleMemorySet } from "./handlers/memory-records.js";
import { handleConversationOrganization } from "./handlers/conversation-organization.js";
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
  CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME,
  CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME,
  CREATE_PROJECT_CANVAS_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  CREATE_SUBTASK_TOOL_NAME,
  EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME,
  HARNESS_SETTINGS_TOOL_NAME,
  ENABLE_SKILL_TOOL_NAME,
  FINAL_RESPONSE_TOOL_NAME,
  SEND_MESSAGE_TOOL_NAME,
  MARK_ARTIFACT_TOOL_NAME,
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  INIT_SANDBOX_TOOL_NAME,
  LIST_SKILLS_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  INDEX_SAVE_TOOL_NAME,
  SEARCH_WEB_TOOL_NAME,
  PULL_LIVE_SYNC_FILE_TOOL_NAME,
  PUSH_LIVE_SYNC_FILE_TOOL_NAME,
  SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  REQUEST_CLARIFICATION_TOOL_NAME,
  REFRESH_GH_TOKEN_TOOL_NAME,
  RUN_SHELL_TOOL_NAME,
  SHELL_SESSION_TOOL_NAME,
  SCHEDULE_TASK_TOOL_NAME,
  LEGACY_SEARCH_TASK_HISTORY_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  START_LONG_HORIZON_TASK_TOOL_NAME,
  START_SUBTASK_TOOL_NAME,
  STOP_TASK_TOOL_NAME,
  SUBMIT_RESPONSE_TOOL_NAME,
  SUBMIT_REVIEW_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  VIEW_TASK_HISTORY_TOOL_NAME,
  WAIT_TOOL_NAME
} from "../agent-tools/index.js";
import { isFunctionCallItem, toContinuityInputItem } from "../agent/utils.js";
import {
  isApplyPatchCallItem,
  isApplyPatchCustomToolCallItem,
  type ApplyPatchCustomToolCall,
  type ApplyPatchFunctionToolCall
} from "../agent/apply-patch.js";
import { reportUnhandledToolFailure } from "./events.js";
import { handleApplyPatch, type ApplyPatchResult } from "./handlers/apply-patch.js";
import { handleExec } from "./handlers/exec.js";
import { EXEC_TOOL_NAME } from "../code-mode/exec-tool.js";
import { handleSearchTools } from "./handlers/search-tools.js";
import { SEARCH_TOOLS_TOOL_NAME } from "../code-mode/search-tools-tool.js";
import { handleMarkArtifact } from "./handlers/artifacts.js";
import { handleUpdateProgress } from "./handlers/progress.js";
import { UPDATE_PROGRESS_TOOL_NAME } from "../agent-tools/progress.js";
import { handleComputerToolCall } from "./handlers/computer.js";
import { handleContextManagementTool } from "./handlers/context-management.js";
import { handleContextManagementV2Tool, isContextManagementV2Tool } from "./handlers/context-management-v2.js";
import { handleViewImage, handleViewPdf } from "./handlers/files.js";
import { handleQueryTasks, handleViewTaskHistory, handleMemorySearch } from "./handlers/history.js";
import { handleIndexLookup, handleIndexSave } from "./handlers/file-index.js";
import { handleCreateProjectCanvas } from "./handlers/create-project-canvas.js";
import { handleShowCanvas } from "./handlers/show-canvas.js";
import {
  handleGetLiveSyncStatus,
  handleListLiveSyncFiles,
  handlePullLiveSyncFile,
  handlePushLiveSyncFile
} from "./handlers/live-sync.js";
import { handleSearchLiveSyncFolder } from "./handlers/live-sync-folder-search.js";
import { handleLiveSyncFileVersions } from "./handlers/live-sync-file-versions.js";
import {
  handleFinalResponse,
  handleSendMessage,
  handleRefreshGitHubToken,
  handleRunShell,
} from "./handlers/shell.js";
import { handleShellSession } from "./handlers/persistent-shell.js";
import { handleWaitTool } from "./handlers/wait.js";
import { handleEnableSkill, handleListSkills, handleSkillToolCall } from "./handlers/skills.js";
import {
  handleEditCurrentTaskSchedule,
  handleScheduleTask,
  handleStopTask
} from "./handlers/scheduling.js";
import { handleCreateSubtask, handleStartSubtask } from "./handlers/subtasks.js";
import { handleHarnessSettings } from "./handlers/harness-settings.js";
import { runStopCheck } from "./handlers/stop-check.js";
import { recordHarnessToolCall } from "../agent/harness-run-state.js";
import {
  handleRequestClarification,
  handleStartLongHorizonTask,
  handleSubmitResponse,
  handleSubmitReview
} from "./handlers/workflows.js";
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
import { getErrorMessage } from "./utils.js";
import { normalizeToolArgumentsText } from "./normalize-tool-arguments.js";

// A failing stop check rejects final_response; once it has failed too often the answer goes
// through with a note saying so.
async function handleFinalResponseWithStopCheck(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  const stopCheck = await runStopCheck(outputItem, ctx);
  if (stopCheck.kind === "rejected") return stopCheck.result;
  const result = await ctx.features.interceptFinalResponse(outputItem, ctx, state) ?? handleFinalResponse(outputItem, state);
  if (stopCheck.kind !== "bypassed" || !result.finalResponse) return result;
  const response = [result.finalResponse.response, stopCheck.note].filter(Boolean).join("\n\n");
  return { ...result, finalResponse: { ...result.finalResponse, response } };
}

function isCustomToolCallItem(outputItem: ResponseOutputItem): outputItem is ResponseCustomToolCall {
  return outputItem.type === "custom_tool_call"
    && typeof outputItem.call_id === "string"
    && typeof outputItem.name === "string";
}

async function dispatchFunctionToolCall(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  // Nested calls arrive already normalized by dispatchNestedToolCall.
  const directTool = ctx.codeModeParentCallId ? undefined : ctx.directFunctionTools?.find((tool) => tool.name === outputItem.name);
  if (directTool) {
    outputItem = { ...outputItem, arguments: normalizeToolArgumentsText(directTool.parameters, outputItem.arguments) };
  }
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
  switch (outputItem.name) {
    case EXEC_TOOL_NAME:
      return handleExec(outputItem, ctx, state, dispatchFunctionToolCall);

    case SEARCH_TOOLS_TOOL_NAME:
      return handleSearchTools(outputItem, ctx, state);

    case "update_conversation_outline":
    case "update_conversation_map":
      return handleConversationOrganization(outputItem, state);
    case APPLY_PATCH_TOOL_NAME:
      return handleApplyPatch(outputItem as ApplyPatchFunctionToolCall, ctx, state);

    case "host_shell":
      return handleHostShell(outputItem, ctx, state);

    case RUN_SHELL_TOOL_NAME:
      return handleRunShell(outputItem, ctx, state);

    case SHELL_SESSION_TOOL_NAME:
      return handleShellSession(outputItem, ctx, state);

    case CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME:
    case CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME:
      return handleContextManagementTool(outputItem, ctx, state);

    case REFRESH_GH_TOKEN_TOOL_NAME:
      return handleRefreshGitHubToken(outputItem, ctx, state);

    case SEND_MESSAGE_TOOL_NAME:
      // Forked lanes inherit the leader's tool list, but only the leader talks to the user.
      if (ctx.swarm?.run.lane) {
        return toolErrorResult("Lanes report through submit, not send_message.");
      }
      return handleSendMessage(outputItem, state);

    case FINAL_RESPONSE_TOOL_NAME:
      if (ctx.swarm?.run.lane) {
        return toolErrorResult("Lanes finish with submit, not final_response. Call submit with your summary and files.");
      }
      if (ctx.runToolOptions.subtasks) await ctx.features.assertSubagentsFinished(ctx.taskId);
      if (
        ctx.workflowContext?.workflowType === "long_horizon"
        && (
          ctx.runMode !== "long_horizon_main"
          || (ctx.workflowContext.longHorizon?.enableReviewPhase !== false && ctx.workflowContext.phase !== "approved")
        )
      ) {
        return toolErrorResult("Long Horizon review approval is required before final_response. Continue the workflow with its available action.");
      }
      return handleFinalResponseWithStopCheck(outputItem, ctx, state);

    case MARK_ARTIFACT_TOOL_NAME:
      return handleMarkArtifact(outputItem, ctx, state);

    case UPDATE_PROGRESS_TOOL_NAME:
      return handleUpdateProgress(outputItem, ctx, state);

    case CREATE_PROJECT_CANVAS_TOOL_NAME:
      return handleCreateProjectCanvas(outputItem, ctx, state);

    case SHOW_CANVAS_TOOL_NAME:
      return handleShowCanvas(outputItem, ctx, state);

    case INIT_SANDBOX_TOOL_NAME: {
      const result = await ctx.initializeSandbox?.();
      return {
        output: {
          ok: true,
          alreadyInitialized: result?.alreadyInitialized === true,
          message: result?.alreadyInitialized === true
            ? "Sandbox was already initialized. Full tools are available."
            : "Sandbox initialized. Full tools are available on the next turn."
        }
      };
    }

    case WAIT_TOOL_NAME:
      return handleWaitTool(outputItem, ctx, state);

    case STOP_TASK_TOOL_NAME:
      return handleStopTask(outputItem, ctx, state);

    case VIEW_IMAGE_TOOL_NAME:
      return handleViewImage(outputItem, ctx, state);

    case VIEW_PDF_FILE_TOOL_NAME:
      if (ctx.compatibilityModes?.includes("disablePdfFile")) {
        throw new Error("view_pdf_file is disabled for this model.");
      }
      return handleViewPdf(outputItem, ctx, state);

    case QUERY_TASKS_TOOL_NAME:
    case LEGACY_SEARCH_TASK_HISTORY_TOOL_NAME:
      return handleQueryTasks(outputItem, ctx, state);

    case VIEW_TASK_HISTORY_TOOL_NAME:
      return handleViewTaskHistory(outputItem, ctx, state);

    case MEMORY_SEARCH_TOOL_NAME:
      return handleMemorySearch(outputItem, ctx, state);

    case READ_TASK_EVIDENCE_TOOL_NAME:
      return handleReadTaskEvidence(outputItem, ctx, state);

    case MEMORY_SET_TOOL_NAME:
      return handleMemorySet(outputItem, ctx, state);

    case MEMORY_RETIRE_TOOL_NAME:
      return handleMemoryRetire(outputItem, ctx, state);

    case MEMORY_QUERY_TOOL_NAME:
      return handleMemoryQuery(outputItem, ctx, state);

    case INDEX_LOOKUP_TOOL_NAME:
      return handleIndexLookup(outputItem, ctx, state);

    case INDEX_SAVE_TOOL_NAME:
      return handleIndexSave(outputItem, ctx, state);

    case SEARCH_WEB_TOOL_NAME:
      return handleSearchWeb(outputItem, ctx, state);

    case LIST_LIVE_SYNC_FILES_TOOL_NAME:
      return handleListLiveSyncFiles(outputItem, ctx, state);

    case GET_LIVE_SYNC_STATUS_TOOL_NAME:
      return handleGetLiveSyncStatus(outputItem, ctx, state);

    case PULL_LIVE_SYNC_FILE_TOOL_NAME:
      return handlePullLiveSyncFile(outputItem, ctx, state);

    case PUSH_LIVE_SYNC_FILE_TOOL_NAME:
      return handlePushLiveSyncFile(outputItem, ctx, state);

    case SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME:
      return handleSearchLiveSyncFolder(outputItem, ctx, state);

    case LIVE_SYNC_FILE_VERSIONS_TOOL_NAME:
      return handleLiveSyncFileVersions(outputItem, ctx, state);

    case LIST_SKILLS_TOOL_NAME:
      return handleListSkills(outputItem, ctx, state);

    case ENABLE_SKILL_TOOL_NAME:
      return handleEnableSkill(outputItem, ctx, state);

    case SCHEDULE_TASK_TOOL_NAME:
      return handleScheduleTask(outputItem, ctx, state);

    case EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME:
      return handleEditCurrentTaskSchedule(outputItem, ctx, state);

    case HARNESS_SETTINGS_TOOL_NAME:
      return handleHarnessSettings(outputItem, ctx, state);

    case CREATE_SUBTASK_TOOL_NAME:
      return handleCreateSubtask(outputItem, ctx, state);

    case START_SUBTASK_TOOL_NAME:
      return handleStartSubtask(outputItem, ctx, state);

    case START_LONG_HORIZON_TASK_TOOL_NAME:
      return handleStartLongHorizonTask(outputItem, ctx, state);

    case REQUEST_CLARIFICATION_TOOL_NAME:
      return handleRequestClarification(outputItem, ctx);

    case SUBMIT_RESPONSE_TOOL_NAME:
      return handleSubmitResponse(outputItem, ctx, state);

    case SUBMIT_REVIEW_TOOL_NAME:
      return handleSubmitReview(outputItem, ctx, state);

    default:
      return await handleComputerToolCall(outputItem, ctx, state)
        ?? await handleSkillToolCall(outputItem, ctx, state)
        ?? toolErrorResult(`Unknown tool: ${outputItem.name}`);
  }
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
  let sawToolCall = false;
  let sawFunctionToolCall = false;
  let finalResponse: ToolDispatchResult["finalResponse"] = null;
  let waitRequest: ToolDispatchResult["waitRequest"] = null;
  let stopRequest: ToolDispatchResult["stopRequest"] = null;
  let workflowPause: ToolDispatchResult["workflowPause"] = null;

  // Deliver updates before any blocking sibling call, retaining the provider's original
  // response order in history for replay and prompt caching.
  const isSendMessage = (item: ResponseOutputItem) => isFunctionCallItem(item) && item.name === SEND_MESSAGE_TOOL_NAME;
  const dispatchItems = [...effectiveItems.filter(isSendMessage), ...effectiveItems.filter((item) => !isSendMessage(item))];
  for (const rawOutputItem of dispatchItems) {
    const outputItem = rawOutputItem;
    await ctx.assertNotCancelled();

    if (isApplyPatchCustomToolCallItem(outputItem) && hasCustomToolOutput(state, outputItem.call_id)) {
      sawToolCall = true;
      sawFunctionToolCall = true;
      continue;
    }

    if (isFunctionCallItem(outputItem) && hasFunctionCallOutput(state, outputItem.call_id)) {
      sawToolCall = true;
      sawFunctionToolCall = true;
      continue;
    }

    if (isApplyPatchCallItem(outputItem) && hasApplyPatchCallOutput(state, outputItem.call_id)) {
      sawToolCall = true;
      continue;
    }

    const repeatedCallReminder = isFunctionCallItem(outputItem)
      ? trackRepeatedToolCall(state, outputItem.name, outputItem.arguments)
      : null;
    if (outputItem.type === "custom_tool_call" || outputItem.type === "web_search_call") {
      state.repeatedToolCall = undefined;
    }

    if (isFunctionCallItem(outputItem) && ctx.contextManagementV2 && isContextManagementV2Tool(outputItem.name)) {
      sawToolCall = true;
      sawFunctionToolCall = true;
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
      continue;
    }

    if (ctx.notesOnly && await rejectOutsideNotes(outputItem, ctx, state)) {
      sawToolCall = true;
      continue;
    }

    if (outputItem.type === "web_search_call") {
      sawToolCall = true;
      if (ctx.swarm?.run.lane) recordWebSearchCall(ctx.swarm.run.activity, outputItem);
      continue;
    }

    if (isApplyPatchCallItem(outputItem)) {
      sawToolCall = true;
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
      continue;
    }

    if (isApplyPatchCustomToolCallItem(outputItem)) {
      sawToolCall = true;
      sawFunctionToolCall = true;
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
      continue;
    }

    if (isCustomToolCallItem(outputItem)) {
      sawToolCall = true;
      sawFunctionToolCall = true;
      if (!hasCustomToolOutput(state, outputItem.call_id)) {
        await recordInContext(ctx, recordCustomToolCallOutput(state, outputItem.call_id, `Error: Unsupported custom tool: ${outputItem.name}`));
      }
      continue;
    }

    if (!isFunctionCallItem(outputItem)) {
      continue;
    }

    sawToolCall = true;
    sawFunctionToolCall = true;
    await ctx.assertNotCancelled();

    let result: ToolCallResult;
    try {
      result = isCutOffFunctionCall(outputItem)
        ? toolErrorResult(CUT_OFF_TOOL_CALL_ERROR)
        : await runRecordedToolCall(
          ctx,
          { callId: outputItem.call_id, name: outputItem.name, arguments: outputItem.arguments },
          () => dispatchFunctionToolCall(outputItem, ctx, state)
        );
    } catch (error) {
      result = toolErrorResult(await reportUnhandledToolFailure(outputItem.name, outputItem.call_id, ctx, error));
    }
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
      finalResponse = result.finalResponse;
    }
    if (result.waitRequest) {
      waitRequest = result.waitRequest;
    }
    if (result.stopRequest) {
      stopRequest = result.stopRequest;
    }
    if (result.workflowPause) {
      workflowPause = result.workflowPause;
    }

    await ctx.assertNotCancelled();
  }

  return { sawToolCall, sawFunctionToolCall, plainTextDelivered, finalResponse, waitRequest, stopRequest, workflowPause };
}
