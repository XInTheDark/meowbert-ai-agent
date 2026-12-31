import { workspaceFileFeatures } from "@meowbert/shared/workspace-file-features";
import { normalizeWorkspaceFileHost } from "@meowbert/shared/workspace-file-host";
import { normalizeWorkspaceType } from "@meowbert/shared/workspace-type";
import { getSandboxNetworkEnabledOverride } from "@meowbert/shared/workspace-agent-settings";
import { useMemo } from "react";
import { EyeOff, Zap } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAppRuntime } from "../../contexts/AppRuntimeContext";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { ChatInput } from "../../components/taskConversation/ChatInput";
import { EnvironmentFilePickerModal } from "../../components/modals/EnvironmentFilePickerModal";
import { CanvasPickerModal } from "../../components/modals/CanvasPickerModal";
import { SourceFilePickerModal } from "../../components/modals/SourceFilePickerModal";
import { useFileUpload } from "../../hooks/useFileUpload";
import { useTaskInputCatalog } from "../../hooks/useTaskInputCatalog";
import { buildDefaultTaskParameters } from "../../task/taskParameters";
import { buildTaskInputAttachmentPath } from "../../task/taskFileDestinations";
import { getTaskUiPreferencesForUser } from "../../task/taskPagePreferences";
import { SuggestedActionPills } from "../../project/suggestedActions/SuggestedActionPills";
import { useProjectSuggestedActions } from "../../project/suggestedActions/useProjectSuggestedActions";
import { normalizeToolOptions } from "../../task/taskInputDrafts";
import { canSelectTaskModel } from "../../task/taskModelSelection";
import { resolveWorkflowForAgentChange } from "../../task/agentSwarmPresetWorkflow";
import { useSubscriptionUsageWarning } from "../../subscription/usageLimits";
import { TaskExecutionSelector } from "../../task/TaskExecutionSelector";
import { canAttachHostFolderForTarget, useAttachHostFolderAction } from "../../task/useHostFolderAttachment";
import { useWorkspaceCodeFolders } from "../../task/useWorkspaceCodeFolders";
import { CodeFolderMenu } from "../../components/codeWorkspace/CodeFolderMenu";
import { TaskAdvancedOptions } from "../../task/TaskAdvancedOptions";
import { deriveComposerModes } from "./composer/composerModes";
import { resolveComposerAgentId } from "./composer/resolveComposerAgentId";
import { useCodeWorkspaceDefaultExecutionTarget } from "./composer/useCodeWorkspaceDefaultExecutionTarget";
import { useComposerBridgeControl } from "./composer/useComposerBridgeControl";
import { useComposerCanvas } from "./composer/useComposerCanvas";
import { useComposerIncognito } from "./composer/useComposerIncognito";
import { useComposerPickers } from "./composer/useComposerPickers";
import { useSubmitComposerTask } from "./composer/useSubmitComposerTask";
import { useSyncDraftAttachments, useTaskComposerDraft } from "./composer/useTaskComposerDraft";

export function TaskComposerPage() {
  const { api, token, user, activeWorkspaceId, activeEnvironmentId, environments, workspaceSettings, refreshTasks, workspaces, setFlash } = useWorkspaceApp();
  const { capabilities } = useAppRuntime();
  const navigate = useNavigate();
  const pickers = useComposerPickers();
  const { selectedSource, setSelectedSource } = pickers;
  const subscriptionUsageWarning = useSubscriptionUsageWarning();
  const {
    availableSkills,
    availableAgents,
    availableSources,
    attachableSources,
    defaultAgentId,
    modelSliderAgentIds,
    modelRouterIds
  } = useTaskInputCatalog(api, activeWorkspaceId, user?.is_super_admin === true);
  const activeWorkspace = workspaces?.find((workspace) => workspace.id === activeWorkspaceId);
  const fileHost = normalizeWorkspaceFileHost(activeWorkspace?.fileHost);
  const isCodeWorkspace = normalizeWorkspaceType(activeWorkspace?.workspaceType) === "code";
  const fileFeatures = workspaceFileFeatures(fileHost);
  const workspaceMemoryEnabled = workspaceSettings?.memoryEnabled === true && fileFeatures.memorySearch;
  const draft = useTaskComposerDraft({
    activeEnvironmentId,
    workspaceMemoryEnabled,
    defaultToolset: workspaceSettings?.defaultToolset
  });
  const { currentDraft, draftDefaults, pendingTaskId, taskInputUploadPath, toolOptions, updateDraft } = draft;
  const isLocalTarget = currentDraft.executionTarget.kind === "local" || fileHost.kind === "device";

  const {
    attachments,
    uploadFiles,
    removeAttachment,
    toggleAttachmentForceInclude,
    isUploading,
    pendingUploads,
    uploadError,
    appendAttachments
  } = useFileUpload(api, activeEnvironmentId, {
    destinationPath: taskInputUploadPath,
    createDirectories: true,
    toAttachmentPath: (uploaded) => buildTaskInputAttachmentPath(taskInputUploadPath, uploaded.relativePath, uploaded.name),
    initialAttachments: currentDraft.attachments
  });

  const taskUiPreferences = useMemo(() => getTaskUiPreferencesForUser(user), [user?.task_page_preferences]);
  const prompt = currentDraft.prompt;
  const selectedAgentId = useMemo(
    () => resolveComposerAgentId({ user, availableAgents, draftAgentId: currentDraft.agentId, defaultAgentId }),
    [availableAgents, currentDraft.agentId, defaultAgentId, user]
  );
  const taskParameters = currentDraft.taskParameters;
  const workflow = currentDraft.workflow;
  const { openInCanvasMode, selectedInteractiveCanvas } = useComposerCanvas({ api, activeEnvironmentId, updateDraft });
  const isInteractiveCanvasEnabled = selectedInteractiveCanvas !== null;
  const { incognitoMode, setIncognitoMode } = useComposerIncognito(workflow.type === "standard", isInteractiveCanvasEnabled);
  const modes = deriveComposerModes(currentDraft, isInteractiveCanvasEnabled, incognitoMode);
  const { effectiveIncognitoMode, effectiveQuickMode, hasSchedule, quickMode, restrictionsDisabledReason } = modes;
  const activeProject = environments?.find((environment) => environment.id === activeEnvironmentId);
  const networkAlreadyOff = (getSandboxNetworkEnabledOverride(activeProject?.json_payload) ?? workspaceSettings?.effectiveSandboxNetworkEnabled ?? true) === false;
  const { bridgeControl, executionTargets, selectExecutionTarget } = useComposerBridgeControl({
    api,
    activeEnvironmentId,
    isDesktop: capabilities.isDesktop,
    draft,
    modes
  });
  const codeFolders = useWorkspaceCodeFolders(isCodeWorkspace && capabilities.isDesktop);
  useCodeWorkspaceDefaultExecutionTarget({
    enabled: isCodeWorkspace && capabilities.isDesktop,
    projectId: activeEnvironmentId,
    target: currentDraft.executionTarget,
    targets: executionTargets,
    onSelect: selectExecutionTarget
  });
  const onAttachHostFolder = useAttachHostFolderAction({
    enabled: canAttachHostFolderForTarget({
      isDesktop: capabilities.isDesktop,
      currentDeviceId: executionTargets.currentDeviceId,
      executionTarget: currentDraft.executionTarget
    }),
    onAttach: appendAttachments,
    onError: (text) => setFlash({ tone: "error", text })
  });
  const suggestedActions = useProjectSuggestedActions(api, activeWorkspaceId, activeEnvironmentId);
  useSyncDraftAttachments(activeEnvironmentId, attachments, updateDraft);

  const { error, isSubmitting, submitTask } = useSubmitComposerTask({
    api,
    activeWorkspaceId,
    activeEnvironmentId,
    request: {
      draft: currentDraft,
      pendingTaskId,
      toolOptions,
      attachments,
      modes,
      canvas: selectedInteractiveCanvas,
      selectedAgentId,
      workspaceMemoryEnabled,
      networkAlreadyOff,
      isDesktop: capabilities.isDesktop,
      isLocalTarget
    },
    onCreated: (environmentId) => {
      draft.clearSentDraft(environmentId);
      setIncognitoMode(false);
    },
    refreshTasks
  });

  if (!activeEnvironmentId) {
    return (
      <section className="page-content">
        <article className="section-card empty-card">
          <h3>No project selected</h3>
          <p>Choose a project before creating a task.</p>
        </article>
      </section>
    );
  }

  return (
    <div className="chat-layout task-composer-page" style={{ alignItems: "center", justifyContent: "center", display: "flex", flexDirection: "column" }}>
      <div className="task-composer-mode-toggles">
        {isCodeWorkspace && capabilities.isDesktop ? (
          <CodeFolderMenu
            workspaceId={activeWorkspaceId}
            activeProject={activeProject}
            projects={environments}
            foldersByProjectId={codeFolders.foldersByProjectId}
            disabled={isSubmitting || codeFolders.isBusy}
            onOpenFolder={codeFolders.openFolder}
            onAddFolder={codeFolders.addFolderToProject}
            onMoveFolder={codeFolders.moveFolderToProject}
            onUnlinkFolder={codeFolders.unlinkFolder}
            onRevealFolder={codeFolders.revealFolder}
          />
        ) : null}
        {capabilities.isDesktop ? (
          <TaskExecutionSelector
            api={api}
            projectId={activeEnvironmentId}
            target={currentDraft.executionTarget}
            targets={executionTargets}
            disabled={isSubmitting}
            onChange={selectExecutionTarget}
          />
        ) : null}
        <TaskAdvancedOptions
          value={currentDraft.restrictions}
          onChange={(restrictions) => updateDraft((draft) => ({ ...draft, restrictions }))}
          disabledReason={restrictionsDisabledReason}
          networkAlreadyOff={networkAlreadyOff}
          disabled={isSubmitting}
        />
        <button
          type="button"
          className={`task-composer-mode-toggle${effectiveQuickMode ? " active quick" : ""}`}
          aria-pressed={effectiveQuickMode}
          aria-label={quickMode ? "Turn off Quick mode" : "Turn on Quick mode"}
          title={isInteractiveCanvasEnabled ? "Quick mode is disabled for canvas tasks" : effectiveQuickMode ? "Quick mode is on" : "Quick mode"}
          disabled={isSubmitting || workflow.type !== "standard" || isInteractiveCanvasEnabled}
          onClick={() => {
            updateDraft((current) => ({
              ...current,
              quickMode: current.workflow.type === "standard" ? !current.quickMode : false
            }));
          }}
        >
          <Zap size={18} />
        </button>
        <button
          type="button"
          className={`task-composer-mode-toggle${effectiveIncognitoMode ? " active incognito" : ""}`}
          aria-pressed={effectiveIncognitoMode}
          aria-label={incognitoMode ? "Turn off incognito chat" : "Turn on incognito chat"}
          title={hasSchedule ? "Incognito chat is disabled for scheduled tasks" : isInteractiveCanvasEnabled ? "Incognito chat is disabled for canvas tasks" : effectiveIncognitoMode ? "Incognito chat is on" : "Incognito chat"}
          disabled={isSubmitting || workflow.type !== "standard" || isInteractiveCanvasEnabled || hasSchedule}
          onClick={() => setIncognitoMode((current) => !current)}
        >
          <EyeOff size={18} />
        </button>
      </div>
      <div className="task-composer-container">
        <h1 className="task-composer-greeting">What can I help you with?</h1>

        <div data-onboarding-id="task-composer-input">
          <ChatInput
            value={prompt}
            onChange={(value) => {
              updateDraft((current) => ({
                ...current,
                prompt: value
              }));
            }}
            onSubmit={submitTask}
            onScheduleSend={(sendAt) => void submitTask(sendAt)}
            isSubmitting={isSubmitting}
            attachments={attachments}
            onRemoveAttachment={removeAttachment}
            onToggleAttachmentForceInclude={toggleAttachmentForceInclude}
            onAttachFiles={uploadFiles}
            onAttachHostFolder={onAttachHostFolder}
            onOpenEnvironmentFiles={() => pickers.setIsEnvironmentFilePickerOpen(true)}
            onOpenCanvases={fileFeatures.canvases ? () => pickers.setIsCanvasPickerOpen(true) : undefined}
            isUploading={isUploading}
            pendingUploads={pendingUploads}
            toolOptions={toolOptions}
            allowSubtasksOption={!isLocalTarget}
            showMemorySearch={workspaceMemoryEnabled}
            showComputerUse={capabilities.isDesktop}
            onToolOptionsChange={(nextToolOptions) => {
              updateDraft((current) => ({
                ...current,
                toolOptions: normalizeToolOptions(nextToolOptions, draftDefaults)
              }));
            }}
            taskParameters={taskParameters}
            workflowConfig={workflow}
            onTaskParametersChange={(nextTaskParameters) => {
              updateDraft((current) => ({
                ...current,
                taskParameters: nextTaskParameters
              }));
            }}
            onWorkflowConfigChange={(nextWorkflowConfig) => {
              updateDraft((current) => ({
                ...current,
                workflow: nextWorkflowConfig,
                quickMode: nextWorkflowConfig.type === "standard" ? current.quickMode : false,
                taskParameters: nextWorkflowConfig.type === "standard"
                  ? current.taskParameters
                  : {
                    ...current.taskParameters,
                    schedule: buildDefaultTaskParameters().schedule
                  }
              }));
            }}
            taskParametersMode="create"
            availableSkills={fileFeatures.canvases ? availableSkills : availableSkills.filter((skill) => skill.id !== "html-canvas")}
            availableSources={availableSources}
            attachableSources={attachableSources}
            availableAgents={availableAgents}
            selectedAgentId={selectedAgentId}
            defaultAgentId={defaultAgentId}
            modelSliderAgentIds={modelSliderAgentIds}
            modelRouterIds={modelRouterIds}
            onAgentChange={(nextAgentId) => {
              updateDraft((current) => {
                const workflow = resolveWorkflowForAgentChange({
                  workflow: current.workflow,
                  previousAgent: availableAgents.find((agent) => agent.id === selectedAgentId),
                  nextAgent: availableAgents.find((agent) => agent.id === nextAgentId)
                });
                return {
                  ...current,
                  agentId: nextAgentId,
                  workflow,
                  quickMode: workflow.type === "standard" ? current.quickMode : false,
                  taskParameters: workflow.type === "standard"
                    ? current.taskParameters
                    : { ...current.taskParameters, schedule: buildDefaultTaskParameters().schedule }
                };
              });
            }}
            onSourceSetupRequested={() => {
              navigate(`/app/${activeWorkspaceId}/connectors?tab=sources`);
            }}
            onOpenSourceFiles={(source) => setSelectedSource(source)}
            showAgentSwitcher={canSelectTaskModel(user)}
            bridgeControl={bridgeControl}
            submitWithShiftEnter={taskUiPreferences.sendWithShiftEnter}
            subscriptionUsageWarning={subscriptionUsageWarning}
          />
        </div>

        <SuggestedActionPills
          actions={suggestedActions}
          onSelect={(action) => {
            updateDraft((current) => ({
              ...current,
              prompt: current.prompt.trim() ? `${current.prompt}\n${action.prompt}` : action.prompt
            }));
          }}
        />

        {(error || uploadError) && (
          <p className="error-text" style={{ marginTop: "1rem", textAlign: "center" }}>
            {error || uploadError}
          </p>
        )}
      </div>
      <EnvironmentFilePickerModal
        api={api}
        token={token}
        environmentId={activeEnvironmentId}
        isOpen={pickers.isEnvironmentFilePickerOpen}
        onClose={() => pickers.setIsEnvironmentFilePickerOpen(false)}
        onSelect={appendAttachments}
      />
      <CanvasPickerModal
        api={api}
        projectId={activeEnvironmentId}
        isOpen={pickers.isCanvasPickerOpen}
        onClose={() => pickers.setIsCanvasPickerOpen(false)}
        onAttach={(attachment) => appendAttachments([attachment])}
        onOpenInCanvasMode={(canvas) => openInCanvasMode(canvas, appendAttachments)}
      />
      <SourceFilePickerModal
        api={api}
        workspaceId={activeWorkspaceId}
        environmentId={activeEnvironmentId}
        taskId={pendingTaskId}
        source={selectedSource}
        isOpen={selectedSource !== null}
        onClose={() => setSelectedSource(null)}
        onSelect={appendAttachments}
        destinationPath={taskInputUploadPath}
        createDirectories
        toAttachmentPath={(uploaded) => buildTaskInputAttachmentPath(taskInputUploadPath, uploaded.relativePath, uploaded.name)}
      />
    </div>
  );
}
