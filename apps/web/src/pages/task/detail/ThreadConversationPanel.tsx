import { useEffect, useMemo, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import { InlineProgressBar } from "../../../components/InlineProgressBar";
import type { SelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";
import { SourceFilePickerModal } from "../../../components/modals/SourceFilePickerModal";
import { useFileUpload } from "../../../hooks/useFileUpload";
import { useTaskHostFolderAttachment } from "../../../task/useHostFolderAttachment";
import { useRunningSince } from "../../../hooks/useRunningSince";
import type { TaskAssistantMessageDisplayPreferences, TaskToolOptions } from "../../../lib/types";
import type { WorkspaceSourceSummary } from "../../../sources/sourceTypes";
import { buildTaskInputAttachmentPath, buildTaskInputsDestinationPath } from "../../../task/taskFileDestinations";
import { TaskDetailConversationPane } from "./TaskDetailConversationPane";
import type { TaskThreadSidebarPanel } from "./taskThreadSidebarTypes";
import { ThreadSidebarHeader } from "./ThreadSidebarHeader";
import { useTaskBridgeControl } from "./useTaskBridgeControl";
import { useTaskDetailEvents } from "./useTaskDetailEvents";
import { useThreadBranchSwitcher } from "./useThreadBranchSwitcher";
import { useThreadMessageDraft, useThreadMessageDraftSync } from "./useThreadMessageDraft";
import { useThreadReply } from "./useThreadReply";
import { useThreadReplyComposer } from "./useThreadReplyComposer";
import { useThreadRouteContext } from "./useThreadRouteContext";
import { getThreadDisplayStatus, isTaskActiveStatus, useThreadTaskDetail } from "./useThreadTaskDetail";
import { createConversationScrollController } from "./conversationScrollController";

/** The thread feed's scroll controller; opening another thread pins it to the bottom again. */
function useThreadScroll(taskId: string) {
  const [threadScroll] = useState(() => createConversationScrollController());

  useEffect(() => {
    threadScroll.followBottom();
  }, [taskId, threadScroll]);

  return threadScroll;
}

interface ThreadConversationPanelProps {
  api: ApiClient;
  token: string | null;
  activeEnvironmentId: string | null;
  activeWorkspaceId: string | null;
  workspaceMemoryEnabled: boolean;
  allowComputerUse: boolean;
  availableSkills: Array<{ id: string; name: string; description: string }>;
  availableSources: WorkspaceSourceSummary[];
  attachableSources: WorkspaceSourceSummary[];
  availableAgents: Array<{ id: string; name: string; description: string }>;
  defaultAgentId: string | null;
  modelSliderAgentIds?: string[];
  modelRouterIds?: string[];
  selectedAgentId: string | null;
  showAgentSwitcher: boolean;
  enableThreadSelectionPopup: boolean;
  submitWithShiftEnter: boolean;
  initialToolOptions: TaskToolOptions;
  assistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  showMessageAuthors?: boolean;
  panel: Extract<TaskThreadSidebarPanel, { kind: "conversation" }>;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onOpenComposer: (
    taskId: string,
    parentMessageId: string,
    parentTaskRootPath: string | null,
    selectedText?: SelectedTextQuote | null
  ) => void;
  onOpenList: (taskId: string, parentMessageId: string, parentTaskRootPath: string | null) => void;
  onRootRefreshRequested: () => void;
  onSourceSetupRequested?: (source: WorkspaceSourceSummary) => void;
}

/** Shows a sidebar thread's conversation and its reply composer. */
export function ThreadConversationPanel(props: ThreadConversationPanelProps) {
  const { api, panel } = props;
  const detail = useThreadTaskDetail(api, panel.taskId);
  const { error, isLoading, loadTask, setError, setTaskDetail, taskDetail } = detail;
  const draft = useThreadMessageDraft(panel.taskId);
  const { followUp, setFollowUp } = draft;
  const [selectedSource, setSelectedSource] = useState<WorkspaceSourceSummary | null>(null);
  const taskRootPath = taskDetail?.task.task_root_path ?? null;
  const { standaloneHref, taskEnvironmentId, taskWorkspaceId } = useThreadRouteContext({
    activeWorkspaceId: props.activeWorkspaceId,
    activeEnvironmentId: props.activeEnvironmentId,
    taskId: panel.taskId,
    taskDetail
  });
  const destinationPath = useMemo(() => buildTaskInputsDestinationPath(taskRootPath), [taskRootPath]);
  const {
    attachments,
    uploadFiles,
    removeAttachment,
    toggleAttachmentForceInclude,
    appendAttachments,
    isUploading,
    pendingUploads,
    uploadError,
    clearAttachments,
    setAttachments
  } = useFileUpload(api, taskEnvironmentId, {
    destinationPath,
    createDirectories: true,
    toAttachmentPath: (uploaded) => buildTaskInputAttachmentPath(destinationPath, uploaded.relativePath, uploaded.name),
    initialAttachments: draft.storedAttachments
  });
  const reply = useThreadReplyComposer({
    taskId: panel.taskId,
    initialToolOptions: props.initialToolOptions,
    defaultSelectedAgentId: props.selectedAgentId,
    threadAgentId: taskDetail?.task.thread_agent_id,
    draft,
    clearAttachments,
    setAttachments
  });
  const { editingMessageId, toolOptions } = reply;
  useThreadMessageDraftSync(draft, attachments, editingMessageId !== null);
  const threadScroll = useThreadScroll(panel.taskId);
  const { hydratedMessageIds, messageTree, renderBranchSwitcher, threadCountsByParentMessageId } = useThreadBranchSwitcher({
    api,
    taskId: panel.taskId,
    taskDetail,
    activeLeafMessageId: detail.activeLeafMessageId,
    setActiveLeafMessageId: detail.setActiveLeafMessageId,
    setError
  });

  const {
    liveToolCalls,
    interruptingLiveToolCallIds,
    isThinking,
    handleInterruptLiveToolCall
  } = useTaskDetailEvents({
    api,
    taskId: panel.taskId,
    token: props.token,
    activeTab: "conversation",
    taskStatus: taskDetail?.task.status,
    loadTaskSnapshot: detail.loadTaskSnapshot,
    setTaskDetail,
    onError: setError
  });

  const displayStatus = taskDetail ? getThreadDisplayStatus(taskDetail) : null;
  const isThreadActive = isTaskActiveStatus(taskDetail?.task.status);
  const stopRunningSince = useRunningSince(isThreadActive, taskDetail?.task.active_run_started_at);
  const threadBridgeControl = useTaskBridgeControl({
    api,
    projectId: taskEnvironmentId,
    task: taskDetail?.task,
    isTaskRunning: isThreadActive,
    onTargetUpdated: (nextTarget) => {
      setTaskDetail((current) => current ? {
        ...current,
        task: { ...current.task, execution_target: nextTarget }
      } : current);
      api.invalidateGet?.({ pathPrefix: `/api/tasks/${panel.taskId}` });
    },
    onError: setError
  });

  useEffect(() => {
    void loadTask();
  }, [loadTask]);

  const { isBusy, sendReply, stopThread } = useThreadReply({
    api,
    taskId: panel.taskId,
    workspaceMemoryEnabled: props.workspaceMemoryEnabled,
    allowComputerUse: props.allowComputerUse,
    isThreadActive,
    detail,
    beforeSend: () => threadScroll.followBottom(),
    onSent: () => {
      setFollowUp("");
      clearAttachments();
      draft.clearStoredDraft();
      reply.setEditingMessageId(null);
    },
    onRootRefreshRequested: props.onRootRefreshRequested
  });

  function handleSubmit(): Promise<void> {
    return sendReply({
      followUp,
      attachments,
      editingMessageId,
      toolOptions,
      selectedAgentId: reply.effectiveSelectedAgentId
    });
  }

  const onAttachHostFolder = useTaskHostFolderAttachment({
    executionTarget: taskDetail?.task.execution_target,
    onAttach: appendAttachments
  });

  return (
    <>
      <ThreadSidebarHeader
        title={taskDetail?.task.title?.trim() || "Thread"}
        subtitle={taskDetail?.task.thread_selected_text ? "Read-only thread" : "Conversation"}
        status={displayStatus}
        canGoBack={props.canGoBack}
        onBack={props.onBack}
        onClose={props.onClose}
        standaloneHref={standaloneHref}
      />
      <div className="thread-sidebar-body thread-sidebar-conversation">
        {isLoading ? <InlineProgressBar pin="top" /> : null}
        {error && !taskDetail ? <p className="error-text">{error}</p> : null}
        {taskDetail ? (
          <>
            {taskDetail.task.thread_selected_text && (taskDetail.messages?.length ?? 0) === 0 ? (
              <blockquote className="thread-conversation-quote">{taskDetail.task.thread_selected_text}</blockquote>
            ) : null}
            <TaskDetailConversationPane
              taskId={panel.taskId}
              messages={messageTree.activeMessages}
              assistantMessageDisplayPreferences={props.assistantMessageDisplayPreferences}
              showMessageAuthors={props.showMessageAuthors ?? false}
              isConversationBootstrapping={false}
              isConversationPageLoading={false}
              conversationPageLoadDirection={null}
              isTaskRunning={isThreadActive}
              isThinking={isThinking}
              chatFeedRef={threadScroll.feedRef}
              onConversationChanged={() => {
                void loadTask({ forceFresh: true });
                props.onRootRefreshRequested();
              }}
              onEditRequested={reply.beginEditMessage}
              renderBranchSwitcher={renderBranchSwitcher}
              threadCountsByParentMessageId={threadCountsByParentMessageId}
              onThreadComposerRequested={(message, selectedText) => {
                props.onOpenComposer(panel.taskId, message.id, taskRootPath, selectedText);
              }}
              onThreadListRequested={(message) => {
                props.onOpenList(panel.taskId, message.id, taskRootPath);
              }}
              enableThreadSelectionPopup={props.enableThreadSelectionPopup}
              liveToolCalls={liveToolCalls}
              onInterruptLiveToolCall={handleInterruptLiveToolCall}
              interruptingLiveToolCallIds={interruptingLiveToolCallIds}
              hydratedMessageIds={hydratedMessageIds}
              onToolGroupExpandRequested={() => {}}
              isMobileViewport={false}
              isMobileInputExpanded
              onMobileInputExpandedChange={() => {}}
              editingMessageId={editingMessageId}
              onCancelEdit={reply.cancelEditMessage}
              isBusy={isBusy}
              followUp={followUp}
              onFollowUpChange={setFollowUp}
              onSubmit={() => {
                void handleSubmit();
              }}
              attachments={attachments}
              onRemoveAttachment={removeAttachment}
              onToggleAttachmentForceInclude={toggleAttachmentForceInclude}
              onAttachFiles={uploadFiles}
              onAttachHostFolder={onAttachHostFolder}
              isUploading={isUploading}
              pendingUploads={pendingUploads}
              toolOptions={toolOptions}
              taskParameters={{
                schedule: { type: "standard", repeat: null, timezone: null, timeLimitSeconds: null },
                maxSteps: null,
                timeLimitSeconds: null,
                allowWaiting: true,
                harness: { stopCheckCommand: null, tokenBudget: null, sandboxKeepWarmMinutes: null }
              }}
              taskType={taskDetail.task.task_type}
              showMemorySearch={props.workspaceMemoryEnabled}
              showComputerUse={props.allowComputerUse}
              allowScheduleTaskOption={false}
              allowSubtasksOption={false}
              onToolOptionsChange={reply.setToolOptions}
              onTaskParametersChange={() => {}}
              onStop={() => {
                void stopThread();
              }}
              stopRunningSince={stopRunningSince}
              availableSkills={props.availableSkills}
              availableSources={props.availableSources}
              attachableSources={props.attachableSources}
              availableAgents={props.availableAgents}
              selectedAgentId={reply.effectiveSelectedAgentId}
              defaultAgentId={props.defaultAgentId}
              modelSliderAgentIds={props.modelSliderAgentIds}
              modelRouterIds={props.modelRouterIds}
              onAgentChange={reply.handleAgentChange}
              onSourceSetupRequested={props.onSourceSetupRequested}
              onOpenSourceFiles={(source) => setSelectedSource(source)}
              showAgentSwitcher={props.showAgentSwitcher}
              bridgeControl={threadBridgeControl}
              errorText={error || uploadError}
              submitWithShiftEnter={props.submitWithShiftEnter}
            />
            <SourceFilePickerModal
              api={api}
              workspaceId={taskWorkspaceId}
              environmentId={taskEnvironmentId}
              taskId={panel.taskId}
              source={selectedSource}
              isOpen={selectedSource !== null}
              onClose={() => setSelectedSource(null)}
              onSelect={appendAttachments}
              destinationPath={destinationPath}
              createDirectories
              toAttachmentPath={(uploaded) => buildTaskInputAttachmentPath(destinationPath, uploaded.relativePath, uploaded.name)}
            />
          </>
        ) : null}
      </div>
    </>
  );
}
