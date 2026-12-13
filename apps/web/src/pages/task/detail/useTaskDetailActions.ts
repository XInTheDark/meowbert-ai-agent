import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { NavigateFunction } from "react-router-dom";
import type {
  FlashMessage,
  Project,
  ProjectCanvasSummary,
  TaskAssistantMessageDisplayPreferences,
  TaskAttachment,
  TaskDetail,
  TaskParameters,
  TaskToolOptions,
  TaskWorkflowComposerConfig
} from "../../../lib/types";
import type { ApiClient } from "../../../lib/api";
import type { PlatformAdapter, PlatformCapabilities, ServerProfile } from "../../../desktop/platform";
import type { SelectedTextQuote, MessageSelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";
import { buildSelectedTextMessage } from "../../../components/taskConversation/selectedTextQuoteUtils";
import { buildTaskArtifactDownloadPath } from "../../../task/taskFileDestinations";
import { buildTaskChatExport, fetchTaskChatExportMessages, type TaskChatExportFormat } from "../../../task/taskChatExport";
import { buildDownloadUrl } from "../../../lib/utils";
import { triggerAuthenticatedBrowserDownload } from "../../../lib/authenticated-download";
import { downloadTextFile } from "../../../lib/browser-download";
import {
  compactTaskContext,
  requestTaskInterrupt,
  runTaskScheduleAction,
  sendTaskFollowUp,
  updateTaskParameters,
  type TaskScheduleAction
} from "./taskDetailMutations";
import type { PendingFollowUpControls } from "./usePendingFollowUp";
import { buildDefaultTaskParameters, buildHarnessPatch, taskScheduleMatches } from "../../../task/taskParameters";
import { findCacheBreakingChanges, type CacheBreakingChange, type FollowUpSetup } from "../../../task/cacheBreakingChanges";
import type { TaskMessageSetup } from "../../../task/taskMessageSetup";

export type CacheWarningChoice = "keep_previous" | "send_anyway";


interface UseTaskDetailActionsInput {
  api: ApiClient;
  token: string;
  taskId: string;
  taskWorkspaceId: string | null;
  taskProjectId: string | null;
  taskRootPath: string | null;
  taskDetail: TaskDetail | null;
  setTaskDetail: Dispatch<SetStateAction<TaskDetail | null>>;
  activeLeafMessageId: string | null;
  setActiveLeafMessageId: Dispatch<SetStateAction<string | null>>;
  loadTask: () => Promise<void>;
  invalidateCurrentTaskCache: () => void;
  refreshTasks: () => Promise<void>;
  refreshWorkspaces: () => Promise<void>;
  setFlash: (flash: FlashMessage | null) => void;
  setError: Dispatch<SetStateAction<string | null>>;
  navigate: NavigateFunction;
  platform: PlatformAdapter;
  capabilities: PlatformCapabilities;
  activeServerProfile: ServerProfile | null;
  activeProject: Project | null | undefined;
  followUp: string;
  setFollowUp: Dispatch<SetStateAction<string>>;
  attachments: TaskAttachment[];
  clearAttachments: () => void;
  editingMessageId: string | null;
  setEditingMessageId: Dispatch<SetStateAction<string | null>>;
  quotedFollowUpSelections: SelectedTextQuote[];
  setQuotedFollowUpSelections: Dispatch<SetStateAction<SelectedTextQuote[]>>;
  setSelectedTextDraft: Dispatch<SetStateAction<MessageSelectedTextQuote | null>>;
  selectedFollowUpCanvas: ProjectCanvasSummary | null;
  setSelectedFollowUpCanvas: Dispatch<SetStateAction<ProjectCanvasSummary | null>>;
  toolOptions: TaskToolOptions;
  taskParameters: TaskParameters;
  workspaceMemoryEnabled: boolean;
  selectedAgentId: string | null;
  // What the task's latest message ran with, which a follow-up is checked against.
  latestSetup: TaskMessageSetup | null;
  selectedMasterTaskAgentId: string | null;
  cancelPendingConversationDraftPersist: () => void;
  clearCurrentConversationDraft: () => void;
  persistedMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  pendingFollowUp: PendingFollowUpControls;
}

function isTaskRunActive(status: string): boolean {
  return ["running", "starting", "queued"].includes(status);
}

function useTaskInterruptActions(input: UseTaskDetailActionsInput) {
  const [isCompacting, setIsCompacting] = useState(false);
  const [isClearingContext, setIsClearingContext] = useState(false);
  const [isScheduleActionBusy, setIsScheduleActionBusy] = useState(false);

  async function requestInterruptAndMarkTask(): Promise<void> {
    if (!input.taskId) return;
    await requestTaskInterrupt(input.api, input.taskId);
    input.setTaskDetail((current) => current ? {
      ...current,
      task: { ...current.task, cancellation_requested: true }
    } : current);
  }

  async function handleCancelTask(): Promise<void> {
    if (!input.taskId) return;
    try {
      input.setError(null);
      await requestInterruptAndMarkTask();
      input.invalidateCurrentTaskCache();
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleCompactContext(): Promise<void> {
    if (!input.taskId) return;
    input.setError(null);
    setIsCompacting(true);
    try {
      await compactTaskContext(input.api, input.taskId);
      input.invalidateCurrentTaskCache();
      await input.loadTask();
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsCompacting(false);
    }
  }

  async function handleClearContext(): Promise<void> {
    if (!input.taskId) return;
    input.setError(null);
    setIsClearingContext(true);
    try {
      await compactTaskContext(input.api, input.taskId, "clear");
      input.invalidateCurrentTaskCache();
      await input.loadTask();
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsClearingContext(false);
    }
  }

  async function runScheduleAction(action: TaskScheduleAction, successMessage: string): Promise<void> {
    if (!input.taskId) return;
    setIsScheduleActionBusy(true);
    input.setError(null);
    try {
      const response = await runTaskScheduleAction(input.api, input.taskId, action);
      input.invalidateCurrentTaskCache();
      await input.loadTask();
      input.setFlash({
        tone: "success",
        text: response.mode === "pending"
          ? `${successMessage} A run is already active, so the next recurring run is queued as pending.`
          : successMessage
      });
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsScheduleActionBusy(false);
    }
  }

  return {
    isCompacting,
    isClearingContext,
    isScheduleActionBusy,
    requestInterruptAndMarkTask,
    handleCancelTask,
    handleCompactContext,
    handleClearContext,
    runScheduleAction
  };
}

function useTaskFollowUpAction(
  input: UseTaskDetailActionsInput,
  requestInterruptAndMarkTask: () => Promise<void>
) {
  const [isBusy, setIsBusy] = useState(false);
  const [cacheWarning, setCacheWarning] = useState<CacheBreakingChange[] | null>(null);
  const [pendingSendAt, setPendingSendAt] = useState<string | undefined>();

  async function submitFollowUp(request: {
    sendAt?: string;
    message: string;
    attachments: UseTaskDetailActionsInput["attachments"];
    editingMessageId: string | null;
    setup?: FollowUpSetup;
  }) {
    if (!input.taskId || !input.taskDetail) throw new Error("Task is not loaded.");
    // An edit branches the conversation, so it stops the run; other follow-ups queue for it.
    if (request.editingMessageId && isTaskRunActive(input.taskDetail.task.status)) {
      await requestInterruptAndMarkTask();
    }
    const response = await sendTaskFollowUp({
      sendAt: request.sendAt,
      api: input.api,
      taskId: input.taskId,
      followUp: request.message,
      attachments: request.attachments,
      editingMessageId: request.editingMessageId,
      toolOptions: request.setup?.toolOptions ?? input.toolOptions,
      workspaceMemoryEnabled: input.workspaceMemoryEnabled,
      allowComputerUse: input.capabilities.isDesktop,
      selectedAgentId: request.setup ? request.setup.agentId : input.selectedAgentId,
      masterTaskAgent: input.taskDetail.task.is_project_master ? { id: input.selectedMasterTaskAgentId } : null,
      interactiveCanvasId: input.taskDetail.task.interactive_canvas_id ?? input.selectedFollowUpCanvas?.id ?? null,
      interactiveCanvasIntent: input.taskDetail.task.interactive_canvas_id || input.selectedFollowUpCanvas ? "update" : null
    });
    input.invalidateCurrentTaskCache();
    if (typeof response.activeLeafMessageId === "string") input.setActiveLeafMessageId(response.activeLeafMessageId);
    if (response.mode === "interrupting") {
      input.setTaskDetail((current) => current ? {
        ...current,
        task: { ...current.task, cancellation_requested: true, resume_after_interrupt: true }
      } : current);
    }
    return response;
  }

  // Without a choice, a follow-up that would lose the prompt cache waits for the user to pick one.
  async function handleSendFollowUp(choice?: CacheWarningChoice, scheduledAt?: string): Promise<void> {
    const sendAt = choice ? pendingSendAt : scheduledAt;
    const message = input.quotedFollowUpSelections.length > 0
      ? buildSelectedTextMessage(input.quotedFollowUpSelections, input.followUp)
      : input.followUp;
    if ((!message.trim() && input.attachments.length === 0) || !input.taskId || !input.taskDetail) return;
    const previous = input.latestSetup;
    if (!choice && !input.editingMessageId) {
      const changes = findCacheBreakingChanges(previous, { toolOptions: input.toolOptions, agentId: input.selectedAgentId });
      if (changes.length > 0) {
        setPendingSendAt(sendAt);
        setCacheWarning(changes);
        return;
      }
    }
    setCacheWarning(null);
    setPendingSendAt(undefined);
    const setup = choice === "keep_previous" && previous
      ? { toolOptions: previous.toolOptions, agentId: previous.agentId ?? input.selectedAgentId }
      : undefined;

    setIsBusy(true);
    input.setError(null);
    // New messages show in the conversation and leave the composer at once; edits wait for the server.
    const sendsOptimistically = !input.editingMessageId && message.trim().length > 0;
    // A message for a running task waits in the queue above the composer rather than the conversation.
    const showsPendingBubble = sendsOptimistically && !sendAt && !isTaskRunActive(input.taskDetail.task.status);
    const sentDraft = { followUp: input.followUp, quotes: input.quotedFollowUpSelections };
    if (sendsOptimistically) {
      if (showsPendingBubble) input.pendingFollowUp.begin(message);
      input.cancelPendingConversationDraftPersist();
      input.setFollowUp("");
      input.setQuotedFollowUpSelections([]);
    }
    try {
      const response = await submitFollowUp({ sendAt, message, attachments: input.attachments, editingMessageId: input.editingMessageId, setup });
      if (sendsOptimistically) {
        input.pendingFollowUp.confirm(response.messageId ?? null);
      } else {
        input.cancelPendingConversationDraftPersist();
        input.setFollowUp("");
        input.setQuotedFollowUpSelections([]);
      }
      input.setSelectedTextDraft(null);
      input.clearAttachments();
      input.setSelectedFollowUpCanvas(null);
      input.clearCurrentConversationDraft();
      input.setEditingMessageId(null);
      await input.loadTask();
    } catch (error) {
      if (sendsOptimistically) {
        input.pendingFollowUp.clear();
        input.setFollowUp((current) => (current.trim().length > 0 ? current : sentDraft.followUp));
        input.setQuotedFollowUpSelections((current) => (current.length > 0 ? current : sentDraft.quotes));
      }
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsBusy(false);
    }
  }

  // Sends a message the user confirmed from a canvas, leaving their composer draft alone.
  async function handleSendPrompt(message: string): Promise<void> {
    if (!message.trim() || !input.taskId || !input.taskDetail || isBusy) return;
    setIsBusy(true);
    input.setError(null);
    if (!isTaskRunActive(input.taskDetail.task.status)) input.pendingFollowUp.begin(message);
    try {
      const response = await submitFollowUp({ message, attachments: [], editingMessageId: null });
      input.pendingFollowUp.confirm(response.messageId ?? null);
      await input.loadTask();
    } catch (error) {
      input.pendingFollowUp.clear();
      input.setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsBusy(false);
    }
  }

  return {
    isBusy,
    handleSendFollowUp,
    handleSendPrompt,
    cacheWarning,
    dismissCacheWarning: () => setCacheWarning(null)
  };
}

function useTaskParameterAction(input: UseTaskDetailActionsInput) {
  async function handleTaskParametersChange(next: TaskParameters): Promise<void> {
    if (!input.taskId) return;
    const scheduleChanged = !taskScheduleMatches(input.taskParameters.schedule, next.schedule);
    const shouldSeedTools = input.taskParameters.schedule.type === "standard" && next.schedule.type !== "standard";
    const updated = await updateTaskParameters(input.api, input.taskId, {
      maxSteps: next.maxSteps,
      timeLimitSeconds: next.timeLimitSeconds,
      allowWaiting: next.allowWaiting,
      ...(scheduleChanged ? { schedule: next.schedule } : {}),
      ...(shouldSeedTools ? { tools: input.toolOptions } : {}),
      harness: buildHarnessPatch(input.taskParameters.harness, next.harness)
    });
    input.invalidateCurrentTaskCache();
    input.setTaskDetail((current) => current ? {
      ...current,
      task: {
        ...current.task,
        max_steps_override: updated.max_steps_override,
        time_limit_seconds: updated.time_limit_seconds,
        allow_waiting: updated.allow_waiting,
        default_timezone: updated.default_timezone,
        task_type: updated.task_type,
        schedule: updated.schedule
      },
      workflow: updated.workflow,
      harness: updated.harness
    } : current);
  }

  async function handleWorkflowChange(nextWorkflow: TaskWorkflowComposerConfig): Promise<void> {
    if (!input.taskId) return;
    const shouldClearSchedule = nextWorkflow.type === "standard"
      && input.taskParameters.schedule.type !== "standard";
    const updated = await updateTaskParameters(input.api, input.taskId, {
      maxSteps: input.taskParameters.maxSteps,
      timeLimitSeconds: input.taskParameters.timeLimitSeconds,
      allowWaiting: input.taskParameters.allowWaiting,
      ...(shouldClearSchedule ? { schedule: buildDefaultTaskParameters().schedule } : {}),
      workflow: nextWorkflow,
      previousWorkflow: input.taskDetail?.workflow
    });
    input.invalidateCurrentTaskCache();
    input.setTaskDetail((current) => current ? {
      ...current,
      task: {
        ...current.task,
        max_steps_override: updated.max_steps_override,
        time_limit_seconds: updated.time_limit_seconds,
        allow_waiting: updated.allow_waiting,
        default_timezone: updated.default_timezone,
        task_type: updated.task_type,
        schedule: updated.schedule
      },
      workflow: updated.workflow,
      harness: updated.harness
    } : current);
  }

  return { handleTaskParametersChange, handleWorkflowChange };
}

function useTaskDisplayPreferences(input: UseTaskDetailActionsInput) {
  const [messageDisplayPreferences, setMessageDisplayPreferences] = useState(input.persistedMessageDisplayPreferences);
  const [isMessageDisplayPreferencesSaving, setIsMessageDisplayPreferencesSaving] = useState(false);
  useEffect(() => setMessageDisplayPreferences(input.persistedMessageDisplayPreferences), [input.persistedMessageDisplayPreferences]);

  async function handleMessageDisplayPreferencesChange(next: TaskAssistantMessageDisplayPreferences): Promise<void> {
    const previous = messageDisplayPreferences;
    setMessageDisplayPreferences(next);
    setIsMessageDisplayPreferencesSaving(true);
    try {
      await input.api.patch("/api/auth/preferences", {
        taskPagePreferences: { assistantMessageDisplay: next }
      });
      try {
        await input.refreshWorkspaces();
      } catch (error) {
        console.error(error);
      }
    } catch (error) {
      setMessageDisplayPreferences(previous);
      input.setFlash({ tone: "error", text: error instanceof Error ? error.message : "Failed to save display settings." });
    } finally {
      setIsMessageDisplayPreferencesSaving(false);
    }
  }

  return { messageDisplayPreferences, isMessageDisplayPreferencesSaving, handleMessageDisplayPreferencesChange };
}

function useTaskExportAndDownloadActions(input: UseTaskDetailActionsInput) {
  const [isExportingChat, setIsExportingChat] = useState(false);
  const [isDownloadingArtifact, setIsDownloadingArtifact] = useState(false);

  async function handleExportChat(format: TaskChatExportFormat): Promise<void> {
    if (!input.taskId || !input.taskDetail || isExportingChat) return;
    setIsExportingChat(true);
    try {
      const conversation = await fetchTaskChatExportMessages({
        api: input.api,
        taskId: input.taskId,
        activeLeafMessageId: input.activeLeafMessageId ?? input.taskDetail.active_leaf_message_id ?? null
      });
      const file = buildTaskChatExport({
        task: input.taskDetail.task,
        activeLeafMessageId: conversation.activeLeafMessageId,
        messages: conversation.messages,
        exportedAt: new Date().toISOString(),
        format
      });
      downloadTextFile(file);
      input.setFlash({ tone: "success", text: `Exported ${file.messageCount} message${file.messageCount === 1 ? "" : "s"}.` });
    } catch (error) {
      input.setFlash({ tone: "error", text: error instanceof Error ? error.message : "Failed to export chat." });
    } finally {
      setIsExportingChat(false);
    }
  }

  async function handleDownloadArtifact(relativePath: string): Promise<void> {
    if (!input.taskProjectId || isDownloadingArtifact) return;
    setIsDownloadingArtifact(true);
    try {
      const downloadPath = buildTaskArtifactDownloadPath(input.taskRootPath, relativePath) ?? relativePath;
      const url = buildDownloadUrl(input.taskProjectId, downloadPath);
      if (input.capabilities.supportsNativeDownloads) {
        const result = await input.platform.saveUrlToFile({
          url,
          token: input.token,
          suggestedFilename: relativePath.split("/").pop() ?? "artifact"
        });
        if (!result.canceled) input.setFlash({ tone: "success", text: "Artifact saved." });
        return;
      }
      await triggerAuthenticatedBrowserDownload({
        url,
        token: input.token,
        suggestedFilename: relativePath.split("/").pop() ?? "artifact"
      });
    } catch (error) {
      input.setFlash({ tone: "error", text: error instanceof Error ? error.message : "Failed to download artifact." });
    } finally {
      setIsDownloadingArtifact(false);
    }
  }

  return { isExportingChat, handleExportChat, isDownloadingArtifact, handleDownloadArtifact };
}

function useTaskNavigationActions(input: UseTaskDetailActionsInput) {
  const [isDeletingPermanently, setIsDeletingPermanently] = useState(false);

  async function handleDeletePermanently(): Promise<void> {
    if (!input.taskId || !input.taskWorkspaceId || !input.taskProjectId) return;
    if (!window.confirm("Delete this incognito chat permanently? This cannot be undone.")) return;
    setIsDeletingPermanently(true);
    input.setError(null);
    try {
      await input.api.delete(`/api/tasks/${input.taskId}`);
      input.api.invalidateGet?.({ pathPrefix: `/api/tasks/${input.taskId}` });
      input.api.invalidateGet?.({ pathPrefix: `/api/projects/${input.taskProjectId}/tasks` });
      await input.refreshTasks();
      input.navigate(`/app/${input.taskWorkspaceId}/projects/${input.taskProjectId}`);
    } catch (error) {
      input.setError(error instanceof Error ? error.message : String(error));
      setIsDeletingPermanently(false);
    }
  }

  function handleViewFiles(): void {
    if (!input.taskProjectId || !input.taskWorkspaceId || !input.taskRootPath) return;
    input.navigate(`/app/${input.taskWorkspaceId}/projects/${input.taskProjectId}/files?path=${encodeURIComponent(input.taskRootPath)}`);
  }

  async function handleOpenTaskFolder(): Promise<void> {
    if (!input.capabilities.supportsRevealPath || input.activeServerProfile?.mode !== "local") {
      input.setFlash({ tone: "error", text: "Open folder is available only in local desktop mode." });
      return;
    }
    if (!input.taskRootPath) {
      input.setFlash({ tone: "error", text: "Task folder is not available yet." });
      return;
    }
    const isAbsolute = input.taskRootPath.startsWith("/") || /^[A-Za-z]:[\\/]/.test(input.taskRootPath);
    const revealInput = isAbsolute
      ? { absolutePath: input.taskRootPath }
      : input.activeProject?.root_path ? { rootPath: input.activeProject.root_path, relativePath: input.taskRootPath } : null;
    if (!revealInput) {
      input.setFlash({ tone: "error", text: "Project path is not available yet." });
      return;
    }
    const result = await input.platform.revealPath(revealInput);
    if (!result.ok) input.setFlash({ tone: "error", text: result.error ?? "Unable to open task folder." });
  }

  return { isDeletingPermanently, handleDeletePermanently, handleViewFiles, handleOpenTaskFolder };
}

export function useTaskDetailActions(input: UseTaskDetailActionsInput) {
  const interruption = useTaskInterruptActions(input);
  return {
    ...interruption,
    ...useTaskFollowUpAction(input, interruption.requestInterruptAndMarkTask),
    ...useTaskParameterAction(input),
    ...useTaskDisplayPreferences(input),
    ...useTaskExportAndDownloadActions(input),
    ...useTaskNavigationActions(input)
  };
}
