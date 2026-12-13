import { memo, useCallback, useMemo, type ReactNode, type RefObject } from "react";
import { buildDefaultTaskAssistantMessageDisplayPreferences, normalizeTaskAssistantMessageDisplayPreferences } from "../../task/taskPagePreferences";
import type { LiveToolCall, TaskAssistantMessageDisplayPreferences, TaskConversationSearchMatch, TaskMessage, TaskThreadSummary } from "../../lib/types";
import { ConversationSearchMatchMarker } from "./ConversationSearchMatchMarker";
import { MemoizedHistoricalConversationItems } from "./HistoricalConversationItems";
import type { ConversationMessageAccessory } from "./conversationMessageAccessories";
import { LiveToolCallsBubble } from "./LiveToolCallsBubble";
import { MarkdownInlineFileContext } from "./MarkdownInlineFileContext";
import { ToolActivityInspectorPanel, type ToolInspectorSelection } from "./ToolActivityInspectorPanel";
import type { MessageSelectedTextQuote } from "./selectedTextQuoteUtils";
export {
  buildStableHistoricalToolGroupDescriptors,
  getHistoricalToolGroupKey
} from "./shared";
import { useConversationActivityInspector } from "./useConversationActivityInspector";
import { useStableHistoricalToolGroupDescriptors } from "./useStableHistoricalToolGroupDescriptors";

export interface TaskConversationMessagesProps {
  messages: TaskMessage[];
  taskId?: string;
  showMessageActions?: boolean;
  showMessageAuthors?: boolean;
  showThinking?: boolean;
  isTaskRunning?: boolean;
  foldFinishedTurns?: boolean;
  messageAccessories?: ConversationMessageAccessory[];
  onConversationChanged?: () => void;
  onEditRequested?: (message: TaskMessage) => void;
  renderBranchSwitcher?: (message: TaskMessage) => ReactNode;
  threadCountsByParentMessageId?: Record<string, number>;
  threadSummariesByParentMessageId?: Record<string, TaskThreadSummary[]>;
  onThreadComposerRequested?: (message: TaskMessage, selectedText?: MessageSelectedTextQuote | null) => void;
  onAssistantSelectionChange?: (selection: MessageSelectedTextQuote | null) => void;
  onQuoteSelection?: (selection: MessageSelectedTextQuote) => void;
  onAskSelectionInThread?: (selection: MessageSelectedTextQuote) => void;
  onOpenSelectionThreads?: (message: TaskMessage, selection: MessageSelectedTextQuote) => void;
  onSubmitSelectionThread?: (selection: MessageSelectedTextQuote, message: string) => void | Promise<void>;
  onThreadListRequested?: (message: TaskMessage) => void;
  enableThreadSelectionPopup?: boolean;
  liveToolCalls?: LiveToolCall[];
  onInterruptLiveToolCall?: (liveCall: LiveToolCall) => void;
  interruptingLiveToolCallIds?: string[];
  hydratedMessageIds?: Set<string>;
  onToolGroupExpandRequested?: (messageIds: string[]) => void;
  assistantMessageDisplayPreferences?: TaskAssistantMessageDisplayPreferences;
  toolInspectorSelection?: ToolInspectorSelection | null;
  onToolInspectorSelectionChange?: (selection: ToolInspectorSelection | null) => void;
  renderToolInspector?: boolean;
  toolDisclosureState?: Record<string, boolean>;
  onToolDisclosureStateChange?: (nextState: Record<string, boolean>) => void;
  buildInlineArtifactUrl?: (relativePath: string) => string | null;
  searchSelectedMessageId?: string | null;
  searchForceExpandedMessageIds?: Set<string>;
  searchSelectedMatch?: TaskConversationSearchMatch | null;
  conversationContainerRef?: RefObject<HTMLElement>;
}


const EMPTY_LIVE_TOOL_CALLS: LiveToolCall[] = [];
const EMPTY_HYDRATED_MESSAGE_IDS = new Set<string>();
const EMPTY_STRING_ARRAY: string[] = [];
const DEFAULT_ASSISTANT_MESSAGE_DISPLAY_PREFERENCES = buildDefaultTaskAssistantMessageDisplayPreferences();

function TaskConversationMessagesComponent(props: TaskConversationMessagesProps) {
  const {
    messages,
    liveToolCalls = EMPTY_LIVE_TOOL_CALLS,
    hydratedMessageIds = EMPTY_HYDRATED_MESSAGE_IDS,
    interruptingLiveToolCallIds = EMPTY_STRING_ARRAY,
    renderToolInspector = true
  } = props;
  const resolvedAssistantMessageDisplayPreferences = useMemo(
    () => normalizeTaskAssistantMessageDisplayPreferences(props.assistantMessageDisplayPreferences),
    [props.assistantMessageDisplayPreferences]
  );
  const historicalToolGroupDescriptorsByStartIndex = useStableHistoricalToolGroupDescriptors(messages);
  const {
    resolvedInspectorSelection, toolDisclosureState, setSelectedInspector, handleToolDisclosureChange,
    handleToolGroupInspectorRequested, handleLiveToolInspectorRequested
  } = useConversationActivityInspector({ ...props, liveToolCalls });
  const handleCloseInspector = useCallback(() => setSelectedInspector(null), [setSelectedInspector]);
  const historicalSelection = resolvedInspectorSelection?.kind === "historical" ? resolvedInspectorSelection : null;

  return (
    <MarkdownInlineFileContext.Provider value={props.buildInlineArtifactUrl ?? null}>
      <MemoizedHistoricalConversationItems
        messages={messages}
        taskId={props.taskId}
        showMessageActions={props.showMessageActions ?? false}
        showMessageAuthors={props.showMessageAuthors}
        onConversationChanged={props.onConversationChanged}
        onEditRequested={props.onEditRequested}
        renderBranchSwitcher={props.renderBranchSwitcher}
        threadCountsByParentMessageId={props.threadCountsByParentMessageId}
        threadSummariesByParentMessageId={props.threadSummariesByParentMessageId}
        onThreadComposerRequested={props.onThreadComposerRequested}
        onAssistantSelectionChange={props.onAssistantSelectionChange}
        onQuoteSelection={props.onQuoteSelection}
        onAskSelectionInThread={props.onAskSelectionInThread}
        onOpenSelectionThreads={props.onOpenSelectionThreads}
        onSubmitSelectionThread={props.onSubmitSelectionThread}
        onThreadListRequested={props.onThreadListRequested}
        enableThreadSelectionPopup={props.enableThreadSelectionPopup ?? true}
        hydratedMessageIds={hydratedMessageIds}
        onToolGroupExpandRequested={props.onToolGroupExpandRequested}
        onToolGroupInspectorRequested={handleToolGroupInspectorRequested}
        selectedToolGroupKey={historicalSelection?.view !== "notices" ? historicalSelection?.groupKey : null}
        selectedNoticeGroupKey={historicalSelection?.view === "notices" ? historicalSelection.groupKey : null}
        defaultAssistantMessageDisplayPreferences={DEFAULT_ASSISTANT_MESSAGE_DISPLAY_PREFERENCES}
        resolvedAssistantMessageDisplayPreferences={resolvedAssistantMessageDisplayPreferences}
        historicalToolGroupDescriptorsByStartIndex={historicalToolGroupDescriptorsByStartIndex}
        buildInlineArtifactUrl={props.buildInlineArtifactUrl}
        searchSelectedMessageId={props.searchSelectedMessageId}
        searchForceExpandedMessageIds={props.searchForceExpandedMessageIds}
        isTaskRunning={props.isTaskRunning}
        foldFinishedTurns={props.foldFinishedTurns}
        messageAccessories={props.messageAccessories}
      />
      {props.conversationContainerRef ? (
        <ConversationSearchMatchMarker
          containerRef={props.conversationContainerRef}
          match={props.searchSelectedMatch ?? null}
          messages={messages}
        />
      ) : null}
      {liveToolCalls.length > 0 ? (
        <LiveToolCallsBubble
          liveToolCalls={liveToolCalls}
          isSelected={resolvedInspectorSelection?.kind === "live"}
          onInspectRequested={handleLiveToolInspectorRequested}
        />
      ) : null}
      {renderToolInspector ? (
        <ToolActivityInspectorPanel
          selection={resolvedInspectorSelection}
          hydratedMessageIds={hydratedMessageIds}
          toolDisclosureState={toolDisclosureState}
          interruptingLiveToolCallIds={interruptingLiveToolCallIds}
          onClose={handleCloseInspector}
          onToolDisclosureChange={handleToolDisclosureChange}
          onInterruptLiveToolCall={props.onInterruptLiveToolCall}
          onExpandRequested={props.onToolGroupExpandRequested}
        />
      ) : null}
      {props.showThinking && resolvedAssistantMessageDisplayPreferences.showThoughts && (
        <div className="chat-bubble assistant">
          <div className="bubble-content thinking-bubble">
            <span className="thinking-dots">
              <span />
              <span />
              <span />
            </span>
          </div>
        </div>
      )}
    </MarkdownInlineFileContext.Provider>
  );
}

export const TaskConversationMessages = memo(TaskConversationMessagesComponent);
