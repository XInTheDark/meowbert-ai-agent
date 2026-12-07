import { type ReactNode, useMemo, useState } from "react";
import { LoaderCircle, PanelTopOpen, X } from "lucide-react";
import { createApiClient } from "../../lib/api";
import { ChatInput } from "../../components/taskConversation/ChatInput";
import { EnvironmentFilePickerModal } from "../../components/modals/EnvironmentFilePickerModal";
import { SourceFilePickerModal } from "../../components/modals/SourceFilePickerModal";
import { useAppRuntime } from "../../contexts/AppRuntimeContext";
import { useFileUpload } from "../../hooks/useFileUpload";
import { useTaskInputCatalog } from "../../hooks/useTaskInputCatalog";
import { buildTaskInputAttachmentPath } from "../../task/taskFileDestinations";
import { normalizeToolOptions } from "../../task/taskInputDrafts";
import { canSelectTaskModel } from "../../task/taskModelSelection";
import type { WorkspaceSourceSummary } from "../../sources/sourceTypes";
import { useQuickAgentContext } from "./useQuickAgentContext";
import { useQuickAgentDraft } from "./useQuickAgentDraft";
import { useQuickAgentSubmit } from "./useQuickAgentSubmit";
import { useQuickAgentWindow } from "./useQuickAgentWindow";

function QuickAgentWindowCard(props: {
  children: ReactNode;
  className?: string;
}) {
  const className = props.className ? `quick-agent-card ${props.className}` : "quick-agent-card";

  return (
    <section className={className}>
      {props.children}
    </section>
  );
}

export function QuickAgentPage(props: {
  token: string | null;
  requiresServerSelection: boolean;
  isRuntimeRefreshing?: boolean;
}) {
  const { activeContext, capabilities, platform, saveActiveContext } = useAppRuntime();
  const api = useMemo(() => (props.token ? createApiClient(props.token) : null), [props.token]);
  const focusToken = useQuickAgentWindow(platform);
  const [error, setError] = useState<string | null>(null);
  const context = useQuickAgentContext({ api, activeContext, setError });
  const {
    environments,
    handleEnvironmentChange,
    handleWorkspaceChange,
    isContextLoading,
    selectedEnvironment,
    selectedEnvironmentId,
    selectedWorkspace,
    selectedWorkspaceId,
    user,
    workspaces
  } = context;
  const [selectedSource, setSelectedSource] = useState<WorkspaceSourceSummary | null>(null);
  const [isEnvironmentFilePickerOpen, setIsEnvironmentFilePickerOpen] = useState(false);
  const {
    availableSkills,
    availableAgents,
    availableSources,
    attachableSources,
    defaultAgentId,
    modelSliderAgentIds,
    modelRouterIds
  } = useTaskInputCatalog(api, selectedWorkspaceId, user?.is_super_admin === true);
  const draft = useQuickAgentDraft({
    selectedEnvironmentId,
    selectedWorkspaceSettings: context.selectedWorkspaceSettings,
    user,
    availableAgents,
    defaultAgentId
  });
  const { pendingTaskId, taskInputUploadPath, toolDefaults, workspaceMemoryEnabled } = draft;

  const {
    attachments,
    uploadFiles,
    removeAttachment,
    toggleAttachmentForceInclude,
    clearAttachments,
    isUploading,
    pendingUploads,
    uploadError,
    appendAttachments
  } = useFileUpload(
    api ?? createApiClient(""),
    selectedEnvironmentId,
    {
      destinationPath: taskInputUploadPath,
      createDirectories: true,
      toAttachmentPath: (uploaded) => buildTaskInputAttachmentPath(taskInputUploadPath, uploaded.relativePath, uploaded.name)
    }
  );
  const { isSubmitting, submitTask } = useQuickAgentSubmit({
    api,
    platform,
    isDesktop: capabilities.isDesktop,
    isRuntimeRefreshing: props.isRuntimeRefreshing,
    workspaceId: selectedWorkspaceId,
    environmentId: selectedEnvironmentId,
    draft,
    attachments,
    clearAttachments,
    saveActiveContext,
    setError
  });

  if (props.requiresServerSelection) {
    return (
      <main className="quick-agent-shell">
        <QuickAgentWindowCard className="quick-agent-empty card">
          <h2>Finish setup first</h2>
          <p className="muted-text">Choose your Meowbert server in the main app before using Quick Agent.</p>
          <div className="row-actions" style={{ justifyContent: "center" }}>
            <button className="btn primary" type="button" onClick={() => void platform.focusMainWindow("/servers")}>
              Open Setup
            </button>
          </div>
        </QuickAgentWindowCard>
      </main>
    );
  }

  if (!props.token) {
    return (
      <main className="quick-agent-shell">
        <QuickAgentWindowCard className="quick-agent-empty card">
          <h2>Sign in to use Quick Agent</h2>
          <p className="muted-text">Quick Agent uses your existing Meowbert session to create tasks instantly.</p>
          <div className="row-actions" style={{ justifyContent: "center" }}>
            <button className="btn primary" type="button" onClick={() => void platform.focusMainWindow("/auth")}>
              Open Sign In
            </button>
          </div>
        </QuickAgentWindowCard>
      </main>
    );
  }

  return (
    <main className="quick-agent-shell">
      <QuickAgentWindowCard>
        <div className="quick-agent-toolbar">
          <div className="quick-agent-context-controls">
            <label className="quick-agent-context-select">
              <select
                aria-label="Workspace"
                value={selectedWorkspaceId ?? ""}
                onChange={(event) => handleWorkspaceChange(event.target.value)}
                disabled={isContextLoading || workspaces.length === 0}
              >
                {workspaces.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>{workspace.name}</option>
                ))}
              </select>
            </label>
            <label className="quick-agent-context-select">
              <select
                aria-label="Project"
                value={selectedEnvironmentId ?? ""}
                onChange={(event) => handleEnvironmentChange(event.target.value)}
                disabled={isContextLoading || environments.length === 0}
              >
                {environments.map((environment) => (
                  <option key={environment.id} value={environment.id}>{environment.name}</option>
                ))}
              </select>
            </label>
          </div>

          <div className="quick-agent-actions">
            <button
              className="btn ghost icon-btn quick-agent-action"
              type="button"
              onClick={() => void platform.focusMainWindow(
                selectedWorkspaceId && selectedEnvironmentId
                  ? `/app/${selectedWorkspaceId}/projects/${selectedEnvironmentId}/tasks/new`
                  : "/app"
              )}
              aria-label="Open Full Composer"
              title="Open Full Composer"
            >
              <PanelTopOpen size={16} />
            </button>
            <button
              className="btn ghost icon-btn quick-agent-action"
              type="button"
              onClick={() => void platform.closeQuickAgent()}
              aria-label="Close Quick Agent"
              title="Close Quick Agent"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {isContextLoading ? (
          <div className="quick-agent-loading muted-text">
            <LoaderCircle size={18} className="spin" />
            <span>Loading your environments…</span>
          </div>
        ) : null}

        {!isContextLoading && (!selectedWorkspace || !selectedEnvironment) ? (
          <div className="quick-agent-empty-state section-card empty-card">
            <h3>No environment available</h3>
            <p>Pick a workspace with an environment, or create one in the main app.</p>
            <button className="btn primary" type="button" onClick={() => void platform.focusMainWindow("/app")}>Open Main App</button>
          </div>
        ) : (
          <div className="quick-agent-composer">
            <ChatInput
              value={draft.prompt}
              onChange={draft.setPrompt}
              onSubmit={() => {
                void submitTask();
              }}
              isSubmitting={isSubmitting || props.isRuntimeRefreshing === true}
              attachments={attachments}
              onRemoveAttachment={removeAttachment}
              onToggleAttachmentForceInclude={toggleAttachmentForceInclude}
              onAttachFiles={uploadFiles}
              onOpenEnvironmentFiles={() => setIsEnvironmentFilePickerOpen(true)}
              isUploading={isUploading}
              pendingUploads={pendingUploads}
              toolOptions={draft.toolOptions}
              showMemorySearch={workspaceMemoryEnabled}
              showComputerUse={capabilities.isDesktop}
              onToolOptionsChange={(nextToolOptions) => {
                draft.setToolOptions(normalizeToolOptions(nextToolOptions, toolDefaults));
              }}
              taskParameters={draft.taskParameters}
              onTaskParametersChange={draft.setTaskParameters}
              taskParametersMode="create"
              availableSkills={availableSkills}
              availableSources={availableSources}
              attachableSources={attachableSources}
              availableAgents={availableAgents}
              selectedAgentId={draft.selectedAgentId}
              defaultAgentId={defaultAgentId}
              modelSliderAgentIds={modelSliderAgentIds}
              modelRouterIds={modelRouterIds}
              onAgentChange={draft.setSelectedAgentId}
              onSourceSetupRequested={() => {
                if (!selectedWorkspaceId) {
                  return;
                }

                void platform.focusMainWindow(`/app/${selectedWorkspaceId}/connectors?tab=sources`);
              }}
              onOpenSourceFiles={(source) => setSelectedSource(source)}
              showAgentSwitcher={canSelectTaskModel(user)}
              placeholder="Ask Bert to handle something…"
              autoFocus
              focusToken={focusToken}
              mobileEnterBehavior="submit"
            />
          </div>
        )}

        {(error || uploadError) ? <p className="error-text quick-agent-error">{error || uploadError}</p> : null}
      </QuickAgentWindowCard>
      <EnvironmentFilePickerModal
        api={api ?? createApiClient("")}
        token={props.token}
        environmentId={selectedEnvironmentId}
        isOpen={isEnvironmentFilePickerOpen}
        onClose={() => setIsEnvironmentFilePickerOpen(false)}
        onSelect={appendAttachments}
      />
      <SourceFilePickerModal
        api={api ?? createApiClient("")}
        workspaceId={selectedWorkspaceId}
        environmentId={selectedEnvironmentId}
        taskId={pendingTaskId}
        source={selectedSource}
        isOpen={selectedSource !== null}
        onClose={() => setSelectedSource(null)}
        onSelect={appendAttachments}
        destinationPath={taskInputUploadPath}
        createDirectories
        toAttachmentPath={(uploaded) => buildTaskInputAttachmentPath(taskInputUploadPath, uploaded.relativePath, uploaded.name)}
      />
    </main>
  );
}
