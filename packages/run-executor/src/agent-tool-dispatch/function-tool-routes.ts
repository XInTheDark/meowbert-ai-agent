import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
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
import { READ_TASK_EVIDENCE_TOOL_NAME } from "../agent-tools/memory-evidence.js";
import { MEMORY_QUERY_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_SET_TOOL_NAME } from "../agent-tools/memory-records.js";
import { UPDATE_PROGRESS_TOOL_NAME } from "../agent-tools/progress.js";
import type { ApplyPatchFunctionToolCall } from "../agent/apply-patch.js";
import { SEARCH_TOOLS_TOOL_NAME } from "../code-mode/search-tools-tool.js";
import { handleApplyPatch } from "./handlers/apply-patch.js";
import { handleMarkArtifact } from "./handlers/artifacts.js";
import { handleContextManagementTool } from "./handlers/context-management.js";
import { handleConversationOrganization } from "./handlers/conversation-organization.js";
import { handleCreateProjectCanvas } from "./handlers/create-project-canvas.js";
import { handleIndexLookup, handleIndexSave } from "./handlers/file-index.js";
import { handleViewImage, handleViewPdf } from "./handlers/files.js";
import { handleHarnessSettings } from "./handlers/harness-settings.js";
import { handleMemorySearch, handleQueryTasks, handleViewTaskHistory } from "./handlers/history.js";
import { handleHostShell } from "./handlers/host-shell.js";
import { handleLiveSyncFileVersions } from "./handlers/live-sync-file-versions.js";
import { handleSearchLiveSyncFolder } from "./handlers/live-sync-folder-search.js";
import {
  handleGetLiveSyncStatus,
  handleListLiveSyncFiles,
  handlePullLiveSyncFile,
  handlePushLiveSyncFile
} from "./handlers/live-sync.js";
import { handleReadTaskEvidence } from "./handlers/memory-evidence.js";
import { handleMemoryQuery, handleMemoryRetire, handleMemorySet } from "./handlers/memory-records.js";
import { handleShellSession } from "./handlers/persistent-shell.js";
import { handleUpdateProgress } from "./handlers/progress.js";
import { handleEditCurrentTaskSchedule, handleScheduleTask, handleStopTask } from "./handlers/scheduling.js";
import { handleSearchTools } from "./handlers/search-tools.js";
import { handleFinalResponse, handleRefreshGitHubToken, handleRunShell, handleSendMessage } from "./handlers/shell.js";
import { handleShowCanvas } from "./handlers/show-canvas.js";
import { handleEnableSkill, handleListSkills } from "./handlers/skills.js";
import { runStopCheck } from "./handlers/stop-check.js";
import { handleCreateSubtask, handleStartSubtask } from "./handlers/subtasks.js";
import { handleWaitTool } from "./handlers/wait.js";
import { handleSearchWeb } from "./handlers/web-search.js";
import {
  handleRequestClarification,
  handleStartLongHorizonTask,
  handleSubmitResponse,
  handleSubmitReview
} from "./handlers/workflows.js";
import { toolErrorResult, type ToolCallResult } from "./tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "./types.js";

type FunctionToolHandler = (
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
) => ToolCallResult | Promise<ToolCallResult>;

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

async function handleFinalResponseCall(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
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
}

async function handleInitSandbox(ctx: ToolDispatchContext): Promise<ToolCallResult> {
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

// The first handler listed for a name wins, as in a switch.
function buildRouteTable(routes: Array<[string, FunctionToolHandler]>): Map<string, FunctionToolHandler> {
  const table = new Map<string, FunctionToolHandler>();
  for (const [name, handler] of routes) {
    if (!table.has(name)) table.set(name, handler);
  }
  return table;
}

/** The handler for each built-in function tool except exec, which dispatches nested calls itself. */
export const FUNCTION_TOOL_ROUTES = buildRouteTable([
  [SEARCH_TOOLS_TOOL_NAME, handleSearchTools],
  ["update_conversation_outline", (item, _ctx, state) => handleConversationOrganization(item, state)],
  ["update_conversation_map", (item, _ctx, state) => handleConversationOrganization(item, state)],
  [APPLY_PATCH_TOOL_NAME, (item, ctx, state) => handleApplyPatch(item as ApplyPatchFunctionToolCall, ctx, state)],
  ["host_shell", handleHostShell],
  [RUN_SHELL_TOOL_NAME, handleRunShell],
  [SHELL_SESSION_TOOL_NAME, handleShellSession],
  [CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME, handleContextManagementTool],
  [CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME, handleContextManagementTool],
  [REFRESH_GH_TOKEN_TOOL_NAME, handleRefreshGitHubToken],
  // Forked lanes inherit the leader's tool list, but only the leader talks to the user.
  [SEND_MESSAGE_TOOL_NAME, (item, ctx, state) => ctx.swarm?.run.lane
    ? toolErrorResult("Lanes report through submit, not send_message.")
    : handleSendMessage(item, state)],
  [FINAL_RESPONSE_TOOL_NAME, handleFinalResponseCall],
  [MARK_ARTIFACT_TOOL_NAME, handleMarkArtifact],
  [UPDATE_PROGRESS_TOOL_NAME, handleUpdateProgress],
  [CREATE_PROJECT_CANVAS_TOOL_NAME, handleCreateProjectCanvas],
  [SHOW_CANVAS_TOOL_NAME, handleShowCanvas],
  [INIT_SANDBOX_TOOL_NAME, (_item, ctx) => handleInitSandbox(ctx)],
  [WAIT_TOOL_NAME, handleWaitTool],
  [STOP_TASK_TOOL_NAME, handleStopTask],
  [VIEW_IMAGE_TOOL_NAME, handleViewImage],
  [VIEW_PDF_FILE_TOOL_NAME, (item, ctx, state) => {
    if (ctx.compatibilityModes?.includes("disablePdfFile")) {
      throw new Error("view_pdf_file is disabled for this model.");
    }
    return handleViewPdf(item, ctx, state);
  }],
  [QUERY_TASKS_TOOL_NAME, handleQueryTasks],
  [LEGACY_SEARCH_TASK_HISTORY_TOOL_NAME, handleQueryTasks],
  [VIEW_TASK_HISTORY_TOOL_NAME, handleViewTaskHistory],
  [MEMORY_SEARCH_TOOL_NAME, handleMemorySearch],
  [READ_TASK_EVIDENCE_TOOL_NAME, handleReadTaskEvidence],
  [MEMORY_SET_TOOL_NAME, handleMemorySet],
  [MEMORY_RETIRE_TOOL_NAME, handleMemoryRetire],
  [MEMORY_QUERY_TOOL_NAME, handleMemoryQuery],
  [INDEX_LOOKUP_TOOL_NAME, handleIndexLookup],
  [INDEX_SAVE_TOOL_NAME, handleIndexSave],
  [SEARCH_WEB_TOOL_NAME, handleSearchWeb],
  [LIST_LIVE_SYNC_FILES_TOOL_NAME, handleListLiveSyncFiles],
  [GET_LIVE_SYNC_STATUS_TOOL_NAME, handleGetLiveSyncStatus],
  [PULL_LIVE_SYNC_FILE_TOOL_NAME, handlePullLiveSyncFile],
  [PUSH_LIVE_SYNC_FILE_TOOL_NAME, handlePushLiveSyncFile],
  [SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME, handleSearchLiveSyncFolder],
  [LIVE_SYNC_FILE_VERSIONS_TOOL_NAME, handleLiveSyncFileVersions],
  [LIST_SKILLS_TOOL_NAME, handleListSkills],
  [ENABLE_SKILL_TOOL_NAME, handleEnableSkill],
  [SCHEDULE_TASK_TOOL_NAME, handleScheduleTask],
  [EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME, handleEditCurrentTaskSchedule],
  [HARNESS_SETTINGS_TOOL_NAME, handleHarnessSettings],
  [CREATE_SUBTASK_TOOL_NAME, handleCreateSubtask],
  [START_SUBTASK_TOOL_NAME, handleStartSubtask],
  [START_LONG_HORIZON_TASK_TOOL_NAME, handleStartLongHorizonTask],
  [REQUEST_CLARIFICATION_TOOL_NAME, (item, ctx) => handleRequestClarification(item, ctx)],
  [SUBMIT_RESPONSE_TOOL_NAME, handleSubmitResponse],
  [SUBMIT_REVIEW_TOOL_NAME, handleSubmitReview]
]);
