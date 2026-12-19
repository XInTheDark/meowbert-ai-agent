import { useEffect, useMemo, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import { ChatInput } from "../../../components/taskConversation/ChatInput";
import { SelectedTextQuoteCard } from "../../../components/taskConversation/SelectedTextQuoteCard";
import type { SelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";
import { SourceFilePickerModal } from "../../../components/modals/SourceFilePickerModal";
import { useFileUpload } from "../../../hooks/useFileUpload";
import { useTaskHostFolderAttachment } from "../../../task/useHostFolderAttachment";
import type { TaskToolOptions } from "../../../lib/types";
import type { WorkspaceSourceSummary } from "../../../sources/sourceTypes";
import { useSubscriptionUsageWarning } from "../../../subscription/usageLimits";
import {
  buildTaskInputAttachmentPath,
  buildTaskInputsDestinationPath,
  buildThreadTaskRootPath
} from "../../../task/taskFileDestinations";
import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { OpenThreadConversationOptions, TaskThreadSidebarPanel } from "./taskThreadSidebarTypes";
import { ThreadComposerOptions } from "./ThreadComposerOptions";
import { ThreadSidebarHeader } from "./ThreadSidebarHeader";
import { useCreateThread } from "./useCreateThread";
import { useThreadExecutionTarget } from "./useThreadExecutionTarget";
import { useThreadMessageDraft, useThreadMessageDraftSync } from "./useThreadMessageDraft";

interface ThreadComposerPanelProps {
  api: ApiClient;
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
  submitWithShiftEnter: boolean;
  initialToolOptions: TaskToolOptions;
  parentExecutionTarget?: TaskExecutionTarget | null;
  panel: Extract<TaskThreadSidebarPanel, { kind: "compose" }>;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onOpenConversation: (taskId: string, options?: OpenThreadConversationOptions) => void;
  onCreated: () => void;
  onSourceSetupRequested?: (source: WorkspaceSourceSummary) => void;
}

/** Composes the first message of a new sidebar thread. */
export function ThreadComposerPanel(props: ThreadComposerPanelProps) {
  const draft = useThreadMessageDraft(props.panel.pendingThreadTaskId);
  const { followUp, setFollowUp } = draft;
  const [toolOptions, setToolOptions] = useState<TaskToolOptions>(props.initialToolOptions);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(props.selectedAgentId);
  const [selectedSource, setSelectedSource] = useState<WorkspaceSourceSummary | null>(null);
  const [selectedTexts, setSelectedTexts] = useState<SelectedTextQuote[]>(() => (
    props.panel.selectedText ? [props.panel.selectedText] : []
  ));
  const [includeFullHistory, setIncludeFullHistory] = useState(false);
  const target = useThreadExecutionTarget({
    api: props.api,
    projectId: props.activeEnvironmentId,
    parentExecutionTarget: props.parentExecutionTarget
  });
  const { bridgeControl, isHostTarget, readOnly: effectiveReadOnly, resetExecutionTarget, setReadOnly } = target;
  const subscriptionUsageWarning = useSubscriptionUsageWarning();
  const destinationPath = useMemo(() => {
    const threadTaskRootPath = buildThreadTaskRootPath(props.panel.parentTaskRootPath, props.panel.pendingThreadTaskId);
    return buildTaskInputsDestinationPath(threadTaskRootPath);
  }, [props.panel.parentTaskRootPath, props.panel.pendingThreadTaskId]);
  const {
    attachments,
    uploadFiles,
    removeAttachment,
    toggleAttachmentForceInclude,
    appendAttachments,
    isUploading,
    pendingUploads,
    uploadError
  } = useFileUpload(props.api, props.activeEnvironmentId, {
    destinationPath,
    createDirectories: true,
    toAttachmentPath: (uploaded) => buildTaskInputAttachmentPath(destinationPath, uploaded.relativePath, uploaded.name),
    initialAttachments: draft.storedAttachments
  });
  useThreadMessageDraftSync(draft, attachments);
  const { createThread, error, isSubmitting, setError } = useCreateThread({
    api: props.api,
    panel: props.panel,
    workspaceMemoryEnabled: props.workspaceMemoryEnabled,
    allowComputerUse: props.allowComputerUse,
    onCreated: (taskId) => {
      setFollowUp("");
      draft.clearStoredDraft();
      props.onCreated();
      props.onOpenConversation(taskId, { replaceTop: true });
    }
  });

  const onAttachHostFolder = useTaskHostFolderAttachment({
    executionTarget: target.executionTargetOverride ?? props.parentExecutionTarget,
    onAttach: appendAttachments,
    onError: setError
  });

  useEffect(() => {
    setToolOptions(props.initialToolOptions);
    setSelectedAgentId(props.selectedAgentId);
    setSelectedTexts(props.panel.selectedText ? [props.panel.selectedText] : []);
    resetExecutionTarget(props.parentExecutionTarget);
    setIncludeFullHistory(false);
    setError(null);
  }, [props.parentExecutionTarget, props.panel.pendingThreadTaskId, props.panel.selectedText, props.selectedAgentId]);

  function handleSubmit(): Promise<void> {
    return createThread({
      followUp,
      attachments,
      selectedTexts,
      toolOptions,
      selectedAgentId,
      includeFullHistory,
      readOnly: effectiveReadOnly,
      executionTargetOverride: target.executionTargetOverride
    });
  }

  return (
    <>
      <ThreadSidebarHeader
        title="New thread"
        subtitle="Ask a follow-up in a sidebar thread"
        canGoBack={props.canGoBack}
        onBack={props.onBack}
        onClose={props.onClose}
      />
      <div className="thread-sidebar-body thread-composer-body">
        <ChatInput
          popoverPlacement="auto"
          value={followUp}
          onChange={setFollowUp}
          onSubmit={() => {
            void handleSubmit();
          }}
          isSubmitting={isSubmitting}
          placeholder="Ask a follow-up..."
          quotedContent={selectedTexts.length > 0 ? (
            <div className="selected-text-quote-list thread-composer-quote-list">
              {selectedTexts.map((quote, index) => (
                <SelectedTextQuoteCard
                  key={`${quote.location ?? "quote"}:${index}:${quote.text.slice(0, 24)}`}
                  quote={quote}
                  onRemove={() => setSelectedTexts((current) => current.filter((_, quoteIndex) => quoteIndex !== index))}
                />
              ))}
            </div>
          ) : null}
          attachments={attachments}
          onRemoveAttachment={removeAttachment}
          onToggleAttachmentForceInclude={toggleAttachmentForceInclude}
          onAttachFiles={uploadFiles}
          onAttachHostFolder={onAttachHostFolder}
          isUploading={isUploading}
          pendingUploads={pendingUploads}
          toolOptions={toolOptions}
          showMemorySearch={props.workspaceMemoryEnabled}
          showComputerUse={props.allowComputerUse}
          allowScheduleTaskOption={false}
          allowSubtasksOption={false}
          onToolOptionsChange={setToolOptions}
          availableSkills={props.availableSkills}
          availableSources={props.availableSources}
          attachableSources={props.attachableSources}
          availableAgents={props.availableAgents}
          selectedAgentId={selectedAgentId}
          defaultAgentId={props.defaultAgentId}
          modelSliderAgentIds={props.modelSliderAgentIds}
          modelRouterIds={props.modelRouterIds}
          onAgentChange={setSelectedAgentId}
          onSourceSetupRequested={props.onSourceSetupRequested}
          onOpenSourceFiles={(source) => setSelectedSource(source)}
          showAgentSwitcher={props.showAgentSwitcher}
          bridgeControl={bridgeControl}
          autoFocus
          submitWithShiftEnter={props.submitWithShiftEnter}
          subscriptionUsageWarning={subscriptionUsageWarning}
        />
        <ThreadComposerOptions
          readOnly={effectiveReadOnly}
          readOnlyDisabledReason={isHostTarget ? "Requires sandbox mode" : null}
          includeFullHistory={includeFullHistory}
          disabled={isSubmitting}
          onReadOnlyChange={setReadOnly}
          onIncludeFullHistoryChange={setIncludeFullHistory}
        />
        {error || uploadError ? <p className="error-text">{error || uploadError}</p> : null}
        <SourceFilePickerModal
          api={props.api}
          workspaceId={props.activeWorkspaceId}
          environmentId={props.activeEnvironmentId}
          taskId={props.panel.pendingThreadTaskId}
          source={selectedSource}
          isOpen={selectedSource !== null}
          onClose={() => setSelectedSource(null)}
          onSelect={appendAttachments}
          destinationPath={destinationPath}
          createDirectories
          toAttachmentPath={(uploaded) => buildTaskInputAttachmentPath(destinationPath, uploaded.relativePath, uploaded.name)}
        />
      </div>
    </>
  );
}
