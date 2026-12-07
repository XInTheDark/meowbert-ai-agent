import { useEffect, useMemo, useState } from "react";
import { MessageSquarePlus } from "lucide-react";
import type { ApiClient } from "../../../lib/api";
import type { SelectedTextQuote } from "../../../components/taskConversation/selectedTextQuoteUtils";
import { InlineProgressBar } from "../../../components/InlineProgressBar";
import { TaskStatusBadge } from "../../../components/tasks/TaskStatusBadge";
import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import { listTaskThreads } from "../../../task/taskThreads";
import type { TaskAssistantMessageDisplayPreferences, TaskThreadSummary, TaskToolOptions } from "../../../lib/types";
import { formatDateTime, formatRelative } from "../../../lib/utils";
import type { WorkspaceSourceSummary } from "../../../sources/sourceTypes";
import type { OpenThreadConversationOptions, TaskThreadSidebarPanel } from "./taskThreadSidebarTypes";
import { ThreadComposerPanel } from "./ThreadComposerPanel";
import { ThreadConversationPanel } from "./ThreadConversationPanel";
import { ThreadSidebarHeader } from "./ThreadSidebarHeader";

function createPendingThreadTaskId(): string {
  return crypto.randomUUID();
}

export type { TaskThreadSidebarPanel } from "./taskThreadSidebarTypes";

function taskThreadMatchesSelectedText(item: TaskThreadSummary, filter: SelectedTextQuote): boolean {
  const selectedText = item.selected_text?.trim();
  if (!selectedText || selectedText !== filter.text.trim()) {
    return false;
  }

  return !filter.location || item.selected_text_location === filter.location || item.selected_text_location === null;
}

function ThreadListPanel(props: {
  api: ApiClient;
  panel: Extract<TaskThreadSidebarPanel, { kind: "list" }>;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  onOpenConversation: (taskId: string, options?: {
    parentTaskId?: string;
    parentMessageId?: string | null;
    selectedText?: SelectedTextQuote | null;
  }) => void;
  onOpenComposer: (
    taskId: string,
    parentMessageId: string,
    parentTaskRootPath: string | null,
    selectedText?: SelectedTextQuote | null
  ) => void;
}) {
  const [items, setItems] = useState<TaskThreadSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    void listTaskThreads(props.api, props.panel.taskId, props.panel.parentMessageId)
      .then((nextItems) => {
        if (!cancelled) {
          setItems(nextItems);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
          setItems([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [props.api, props.panel.parentMessageId, props.panel.taskId]);
  const visibleItems = useMemo(() => {
    const filter = props.panel.selectedTextFilter;
    if (!filter?.text.trim()) {
      return items;
    }

    return items.filter((item) => taskThreadMatchesSelectedText(item, filter));
  }, [items, props.panel.selectedTextFilter]);
  const isFiltered = Boolean(props.panel.selectedTextFilter?.text.trim());

  return (
    <>
      <ThreadSidebarHeader
        title={isFiltered ? "Selected text threads" : "Threads"}
        subtitle={isFiltered ? "Follow-ups for this snippet" : "Follow-ups for this message"}
        canGoBack={props.canGoBack}
        onBack={props.onBack}
        onClose={props.onClose}
      />
      <div className="thread-sidebar-body">
        <div className="thread-sidebar-toolbar">
          <button
            type="button"
            className="btn ghost"
            onClick={() => props.onOpenComposer(
              props.panel.taskId,
              props.panel.parentMessageId,
              props.panel.parentTaskRootPath,
              props.panel.selectedTextFilter ?? null
            )}
          >
            <MessageSquarePlus size={15} />
            New thread
          </button>
        </div>
        {isLoading ? <InlineProgressBar pin="top" /> : null}
        {error ? <p className="error-text">{error}</p> : null}
        {!isLoading && !error && visibleItems.length === 0 ? (
          <p className="muted-text">{isFiltered ? "No threads for this selection yet." : "No threads yet."}</p>
        ) : null}
        <div className="thread-list">
          {visibleItems.map((item) => (
            <button
              key={item.task_id}
              type="button"
              className="thread-list-item"
              onClick={() => props.onOpenConversation(item.task_id, {
                parentTaskId: props.panel.taskId,
                parentMessageId: item.parent_message_id,
                ...(item.selected_text
                  ? {
                      selectedText: {
                        text: item.selected_text,
                        location: item.selected_text_location
                      }
                    }
                  : {})
              })}
            >
              <div className="thread-list-item-header">
                <strong>{item.title?.trim() || "Untitled thread"}</strong>
              </div>
              <div className="thread-list-item-meta">
                <span className="muted-text" title={formatDateTime(item.updated_at)}>
                  {formatRelative(item.updated_at)}
                </span>
                <TaskStatusBadge status={item.status} className="thread-list-item-status" iconSize={12} />
              </div>
              {item.selected_text ? <blockquote className="thread-list-item-quote">{item.selected_text}</blockquote> : null}
              {item.latest_assistant_preview ? (
                <p className="thread-list-item-preview">{item.latest_assistant_preview}</p>
              ) : null}
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

export function TaskThreadSidebar(props: {
  api: ApiClient;
  token: string | null;
  activeProjectId?: string | null;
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
  parentExecutionTarget?: TaskExecutionTarget | null;
  assistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  showMessageAuthors?: boolean;
  stack: TaskThreadSidebarPanel[];
  onBack: () => void;
  onClose: () => void;
  onOpenList: (taskId: string, parentMessageId: string, parentTaskRootPath: string | null) => void;
  onOpenComposer: (
    taskId: string,
    parentMessageId: string,
    parentTaskRootPath: string | null,
    selectedText?: SelectedTextQuote | null
  ) => void;
  onOpenConversation: (taskId: string, options?: OpenThreadConversationOptions) => void;
  onRootRefreshRequested: () => void;
  onSourceSetupRequested?: (source: WorkspaceSourceSummary) => void;
}) {
  const activeEnvironmentId = props.activeProjectId ?? props.activeEnvironmentId;
  const panel = props.stack[props.stack.length - 1] ?? null;
  if (!panel) {
    return null;
  }

  return (
    <aside className="thread-sidebar">
      {panel.kind === "list" ? (
        <ThreadListPanel
          api={props.api}
          panel={panel}
          canGoBack={props.stack.length > 1}
          onBack={props.onBack}
          onClose={props.onClose}
          onOpenConversation={props.onOpenConversation}
          onOpenComposer={props.onOpenComposer}
        />
      ) : null}
      {panel.kind === "compose" ? (
        <ThreadComposerPanel
          api={props.api}
          activeEnvironmentId={activeEnvironmentId}
          activeWorkspaceId={props.activeWorkspaceId}
          workspaceMemoryEnabled={props.workspaceMemoryEnabled}
          allowComputerUse={props.allowComputerUse}
          availableSkills={props.availableSkills}
          availableSources={props.availableSources}
          attachableSources={props.attachableSources}
          availableAgents={props.availableAgents}
          defaultAgentId={props.defaultAgentId}
          modelSliderAgentIds={props.modelSliderAgentIds}
          modelRouterIds={props.modelRouterIds}
          selectedAgentId={props.selectedAgentId}
          showAgentSwitcher={props.showAgentSwitcher}
          submitWithShiftEnter={props.submitWithShiftEnter}
          initialToolOptions={props.initialToolOptions}
          parentExecutionTarget={props.parentExecutionTarget}
          panel={panel}
          canGoBack={props.stack.length > 1}
          onBack={props.onBack}
          onClose={props.onClose}
          onOpenConversation={props.onOpenConversation}
          onCreated={props.onRootRefreshRequested}
          onSourceSetupRequested={props.onSourceSetupRequested}
        />
      ) : null}
      {panel.kind === "conversation" ? (
        <ThreadConversationPanel
          api={props.api}
          token={props.token}
          activeEnvironmentId={activeEnvironmentId}
          activeWorkspaceId={props.activeWorkspaceId}
          workspaceMemoryEnabled={props.workspaceMemoryEnabled}
          allowComputerUse={props.allowComputerUse}
          availableSkills={props.availableSkills}
          availableSources={props.availableSources}
          attachableSources={props.attachableSources}
          availableAgents={props.availableAgents}
          defaultAgentId={props.defaultAgentId}
          modelSliderAgentIds={props.modelSliderAgentIds}
          modelRouterIds={props.modelRouterIds}
          selectedAgentId={props.selectedAgentId}
          showAgentSwitcher={props.showAgentSwitcher}
          enableThreadSelectionPopup={props.enableThreadSelectionPopup}
          submitWithShiftEnter={props.submitWithShiftEnter}
          initialToolOptions={props.initialToolOptions}
          assistantMessageDisplayPreferences={props.assistantMessageDisplayPreferences}
          showMessageAuthors={props.showMessageAuthors ?? false}
          panel={panel}
          canGoBack={props.stack.length > 1}
          onBack={props.onBack}
          onClose={props.onClose}
          onOpenComposer={props.onOpenComposer}
          onOpenList={props.onOpenList}
          onRootRefreshRequested={props.onRootRefreshRequested}
          onSourceSetupRequested={props.onSourceSetupRequested}
        />
      ) : null}
    </aside>
  );
}

export function buildThreadSidebarComposePanel(
  taskId: string,
  parentMessageId: string,
  parentTaskRootPath: string | null,
  selectedText?: SelectedTextQuote | null
): TaskThreadSidebarPanel {
  return {
    kind: "compose",
    taskId,
    parentMessageId,
    parentTaskRootPath,
    selectedText: selectedText?.text.trim() ? selectedText : null,
    pendingThreadTaskId: createPendingThreadTaskId()
  };
}
