import { type JSX, Fragment, memo, useMemo, useState, type ReactNode } from "react";
import { MessageActions } from "./MessageActions";
import { buildTaskMessageExpansionKey } from "../../task/taskMessageExpansionPreferences";
import type {
  TaskAssistantMessageDisplayPreferences,
  TaskMessage,
  TaskThreadSummary
} from "../../lib/types";
import { formatRelative, getMessageText } from "../../lib/utils";
import { AssistantSelectionContent } from "./AssistantSelectionContent";
import { ConversationMessageContent } from "./ConversationMessageContent";
import { ContextCheckpointDialog } from "./ContextCheckpointDialog";
import { SelectedTextQuoteCard } from "./SelectedTextQuoteCard";
import type { MessageSelectedTextQuote } from "./selectedTextQuoteUtils";
import { splitSelectedTextMessage } from "./selectedTextQuoteUtils";
import { CanvasArtifactCard } from "../canvas/CanvasArtifactCard";
import { ManagedTaskCard } from "./ManagedTaskCard";
import {
  formatTokenCount,
  isCompactionMessage,
  isContextCheckpointMessage,
  type ActivityThoughtSummary,
  type StableToolGroupDescriptor
} from "./shared";

import { buildConversationDisplayEntries, type ConversationDisplayEntry } from "./conversationActivityEntries";
import { HistoricalActivityGroup } from "./HistoricalActivityGroup";
import { buildConversationRenderItems, type ConversationEntryItem } from "./conversationTurnFolds";
import { TurnWorkFoldBubble } from "./TurnWorkFoldBubble";
import { insertMessageAccessories, type ConversationMessageAccessory } from "./conversationMessageAccessories";
import {
  buildConversationTurnFooterPlan,
  isUserRenderItem,
  type TurnFallbackFooter
} from "./conversationTurnFooters";

export interface HistoricalConversationItemsProps {
  messages: TaskMessage[];
  taskId?: string;
  showMessageActions: boolean;
  showMessageAuthors?: boolean;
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
  hydratedMessageIds: Set<string>;
  onToolGroupExpandRequested?: (messageIds: string[]) => void;
  onToolGroupInspectorRequested: (selection: {
    groupKey: string;
    toolGroup: TaskMessage[];
    thoughtSummary?: ActivityThoughtSummary;
    notices?: TaskMessage[];
    view?: "notices";
  }) => void;
  selectedToolGroupKey?: string | null;
  selectedNoticeGroupKey?: string | null;
  defaultAssistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  resolvedAssistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  historicalToolGroupDescriptorsByStartIndex: Map<number, StableToolGroupDescriptor>;
  buildInlineArtifactUrl?: (relativePath: string) => string | null;
  searchSelectedMessageId?: string | null;
  searchForceExpandedMessageIds?: Set<string>;
  isTaskRunning?: boolean;
  // Agent Swarm turns tuck the work before their final answer into one row.
  foldFinishedTurns?: boolean;
  messageAccessories?: ConversationMessageAccessory[];
}

function CompactionMessageBubble(props: {
  message: TaskMessage;
  renderBranchSwitcher?: (message: TaskMessage) => ReactNode;
  displayPreferences: TaskAssistantMessageDisplayPreferences;
}): JSX.Element {
  const { message, renderBranchSwitcher, displayPreferences } = props;
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const compactionMeta =
    message.content_json.compaction && typeof message.content_json.compaction === "object"
      ? (message.content_json.compaction as Record<string, unknown>)
      : {};
  const beforeUsage =
    compactionMeta.usageBefore && typeof compactionMeta.usageBefore === "object"
      ? (compactionMeta.usageBefore as Record<string, unknown>)
      : {};
  const afterUsage =
    compactionMeta.usageAfter && typeof compactionMeta.usageAfter === "object"
      ? (compactionMeta.usageAfter as Record<string, unknown>)
      : {};
  const beforeTokens = typeof beforeUsage.usedTokens === "number" ? beforeUsage.usedTokens : null;
  const afterTokens = typeof afterUsage.usedTokens === "number" ? afterUsage.usedTokens : null;
  const trigger = typeof compactionMeta.trigger === "string" ? compactionMeta.trigger : "auto";
  const backend = typeof compactionMeta.backend === "string" ? compactionMeta.backend : "summary";
  const summaryText =
    typeof message.content_json.summary_markdown === "string"
      ? message.content_json.summary_markdown
      : getMessageText(message)
        || (backend === "native"
          ? "## Native Context Compaction\n\nNo human-readable summary is available."
          : "");
  const branchSwitcher = renderBranchSwitcher?.(message);
  const compactionTitle = backend === "native" ? "Context carried forward" : "Conversation summary saved";
  const compactionMetaLabel = `${trigger}, ${backend}`;

  return (
    <div key={message.id} className="chat-bubble system compaction-message" data-message-id={message.id}>
      <div className="bubble-content">
        <div className="compaction-card">
          <div className="compaction-card-main">
            <span className="compaction-marker" aria-hidden="true" />
            <div className="compaction-copy">
              <strong>{compactionTitle}</strong>
              <span>{compactionMetaLabel}, {formatRelative(message.created_at)}</span>
            </div>
          </div>
          {beforeTokens !== null && afterTokens !== null ? (
            <span className="compaction-delta">
              {formatTokenCount(beforeTokens)}{" -> "}{formatTokenCount(afterTokens)}
            </span>
          ) : null}
          <button
            type="button"
            className="compaction-toggle"
            onClick={() => setIsSummaryOpen((current) => !current)}
            aria-expanded={isSummaryOpen}
          >
            {isSummaryOpen ? "Hide summary" : "View summary"}
          </button>
        </div>
        {isSummaryOpen ? (
          <div className="compaction-summary markdown-content">
            <ConversationMessageContent content={summaryText} displayPreferences={displayPreferences} />
          </div>
        ) : null}
      </div>
      {branchSwitcher ? (
        <div className="bubble-footer">
          <div className="bubble-footer-actions">{branchSwitcher}</div>
        </div>
      ) : null}
    </div>
  );
}

function ContextCheckpointMessageBubble(props: {
  message: TaskMessage;
  renderBranchSwitcher?: (message: TaskMessage) => ReactNode;
}): JSX.Element {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const checkpoint = typeof props.message.content_json.checkpoint === "string"
    ? props.message.content_json.checkpoint
    : "";
  const rawAction = props.message.content_json.action;
  const action = rawAction === "trim" ? "trim" : (rawAction === "rollover" ? "rollover" : "compact");
  const trimmedCount = typeof props.message.content_json.trimmed_tool_count === "number"
    ? props.message.content_json.trimmed_tool_count
    : null;
  const reason = typeof props.message.content_json.reason === "string" ? props.message.content_json.reason : null;
  const branchSwitcher = props.renderBranchSwitcher?.(props.message);
  const title = action === "rollover" ? "Context window rollover" : "Context checkpoint saved";
  const detail = action === "rollover"
    ? (reason ? `Rollover (${reason})` : "Rollover")
    : (action === "trim" && trimmedCount !== null
      ? `${trimmedCount} oldest tool call${trimmedCount === 1 ? "" : "s"} trimmed`
      : "Compaction checkpoint");

  return (
    <div className="chat-bubble system compaction-message" data-message-id={props.message.id}>
      <div className="bubble-content">
        <div className="compaction-card">
          <div className="compaction-card-main">
            <span className="compaction-marker" aria-hidden="true" />
            <div className="compaction-copy">
              <strong>{title}</strong>
              <span>{detail}, {formatRelative(props.message.created_at)}</span>
            </div>
          </div>
          <button type="button" className="compaction-toggle" onClick={() => setIsDialogOpen(true)}>
            View checkpoint
          </button>
        </div>
      </div>
      {branchSwitcher ? (
        <div className="bubble-footer">
          <div className="bubble-footer-actions">{branchSwitcher}</div>
        </div>
      ) : null}
      {isDialogOpen ? (
        <ContextCheckpointDialog checkpoint={checkpoint} onClose={() => setIsDialogOpen(false)} />
      ) : null}
    </div>
  );
}

function resolveMessageAuthorLabel(message: TaskMessage, showMessageAuthors: boolean): string | null {
  if (message.role === "user" && message.content_json?.sender === "project_master") {
    return "Master";
  }

  if (!showMessageAuthors || message.role !== "user" || !message.author) {
    return null;
  }

  const displayName = message.author.display_name?.trim();
  if (displayName) {
    return displayName;
  }

  return message.author.email;
}

function buildSelectedTextThreadAnchors(threads: TaskThreadSummary[]): Array<{
  text: string;
  location: string | null;
  threads: TaskThreadSummary[];
}> {
  const anchorsByKey = new Map<string, { text: string; location: string | null; threads: TaskThreadSummary[] }>();
  threads.forEach((thread) => {
    const selectedText = thread.selected_text?.trim();
    if (!selectedText) {
      return;
    }

    const key = `${thread.selected_text_location ?? ""}\n${selectedText}`;
    const existing = anchorsByKey.get(key);
    if (existing) {
      existing.threads.push(thread);
      return;
    }

    anchorsByKey.set(key, {
      text: selectedText,
      location: thread.selected_text_location,
      threads: [thread]
    });
  });

  return [...anchorsByKey.values()];
}

function StandardMessageBubble(props: {
  message: TaskMessage;
  contentOverride?: string;
  isDraft?: boolean;
  taskId?: string;
  showMessageActions: boolean;
  showMessageAuthors: boolean;
  onConversationChanged?: () => void;
  onEditRequested?: (message: TaskMessage) => void;
  renderBranchSwitcher?: (message: TaskMessage) => ReactNode;
  extraBranchCandidates?: TaskMessage[];
  threadCountsByParentMessageId?: Record<string, number>;
  threadSummaries?: TaskThreadSummary[];
  onThreadComposerRequested?: (message: TaskMessage, selectedText?: MessageSelectedTextQuote | null) => void;
  onAssistantSelectionChange?: (selection: MessageSelectedTextQuote | null) => void;
  onQuoteSelection?: (selection: MessageSelectedTextQuote) => void;
  onAskSelectionInThread?: (selection: MessageSelectedTextQuote) => void;
  onOpenSelectionThreads?: (message: TaskMessage, selection: MessageSelectedTextQuote) => void;
  onSubmitSelectionThread?: (selection: MessageSelectedTextQuote, message: string) => void | Promise<void>;
  onThreadListRequested?: (message: TaskMessage) => void;
  enableThreadSelectionPopup?: boolean;
  defaultAssistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  resolvedAssistantMessageDisplayPreferences: TaskAssistantMessageDisplayPreferences;
  searchSelectedMessageId?: string | null;
  searchForceExpandedMessageIds?: Set<string>;
  expansionId?: string;
}): JSX.Element {
  const {
    message,
    contentOverride,
    taskId,
    showMessageActions,
    onConversationChanged,
    onEditRequested,
    renderBranchSwitcher,
    resolvedAssistantMessageDisplayPreferences
  } = props;
  const content = contentOverride ?? getMessageText(message);
  const extraBranchSwitchers = renderBranchSwitcher && props.extraBranchCandidates?.length
    ? props.extraBranchCandidates.flatMap((candidate) => {
      const node = renderBranchSwitcher(candidate);
      return node ? [<Fragment key={candidate.id}>{node}</Fragment>] : [];
    })
    : [];
  const branchSwitcher = renderBranchSwitcher?.(message);
  const canRenderMessageActions = showMessageActions && Boolean(taskId);
  const actionTaskId = canRenderMessageActions ? taskId : undefined;
  const messageDisplayPreferences =
    message.role === "assistant"
      ? resolvedAssistantMessageDisplayPreferences
      : {
          ...resolvedAssistantMessageDisplayPreferences,
          collapseLongMessages: resolvedAssistantMessageDisplayPreferences.collapseLongMessages,
          renderMarkdown: resolvedAssistantMessageDisplayPreferences.renderUserMessages,
          hideCitationMarkers: false
        };
  const threadCount = props.threadCountsByParentMessageId?.[message.id] ?? 0;
  const canStartThread = message.role === "assistant" && typeof props.onThreadComposerRequested === "function";
  const canOpenThreadList = message.role === "assistant" && threadCount > 0 && typeof props.onThreadListRequested === "function";
  const hasFooterActions = extraBranchSwitchers.length > 0 || Boolean(branchSwitcher) || Boolean(actionTaskId);
  const hasFooterActionsOrMeta = hasFooterActions;
  const authorLabel = resolveMessageAuthorLabel(message, props.showMessageAuthors ?? false);
  const [isMessageActionsVisible, setIsMessageActionsVisible] = useState(false);
  const isSearchSelected = props.searchSelectedMessageId === message.id;
  const isSearchForceExpanded = props.searchForceExpandedMessageIds?.has(message.id) ?? false;
  const selectedTextMessage = message.role === "user" ? splitSelectedTextMessage(content) : null;
  const visibleContent = selectedTextMessage?.message ?? content;
  const expansionKey = taskId
    ? buildTaskMessageExpansionKey(taskId, props.expansionId ?? message.id)
    : undefined;
  const threadAnchors = useMemo(
    () => buildSelectedTextThreadAnchors(props.threadSummaries ?? []),
    [props.threadSummaries]
  );

  return (
    <div
      key={message.id}
      className={`chat-bubble ${message.role}${isMessageActionsVisible ? " message-actions-visible" : ""}${isSearchSelected ? " search-selected" : ""}`}
      data-message-id={message.id}
      onBlurCapture={() => setIsMessageActionsVisible(false)}
      onFocusCapture={() => setIsMessageActionsVisible(true)}
      onMouseEnter={() => setIsMessageActionsVisible(true)}
      onMouseLeave={() => setIsMessageActionsVisible(false)}
    >
      {authorLabel ? <div className="message-author-label">{authorLabel}</div> : null}
      {props.isDraft ? <div className="message-draft-label">Draft sent to Check</div> : null}
      <div className="bubble-content markdown-content">
        {message.role === "assistant" ? (
          <AssistantSelectionContent
            content={content}
            displayPreferences={messageDisplayPreferences}
            enabled={canStartThread && (props.enableThreadSelectionPopup ?? true)}
            onSelectionChange={(selection) => {
              props.onAssistantSelectionChange?.(selection ? { ...selection, messageId: message.id } : null);
            }}
            onQuoteSelection={(selection) => props.onQuoteSelection?.({ ...selection, messageId: message.id })}
            onAskSelectionInThread={(selection) => props.onAskSelectionInThread?.({ ...selection, messageId: message.id })}
            onOpenSelectionThreads={(selection) => {
              props.onOpenSelectionThreads?.(message, { ...selection, messageId: message.id });
            }}
            onSubmitSelectionThread={(selection, threadMessage) => (
              props.onSubmitSelectionThread?.({ ...selection, messageId: message.id }, threadMessage)
            )}
            threadAnchors={threadAnchors}
            forceExpanded={isSearchForceExpanded}
            expansionKey={expansionKey}
          />
        ) : (
          <>
            {selectedTextMessage ? (
              <div className="selected-text-quote-list sent-quote-list">
                {selectedTextMessage.quotes.map((quote, index) => (
                  <SelectedTextQuoteCard
                    key={`${quote.location ?? "quote"}:${index}:${quote.text.slice(0, 24)}`}
                    quote={quote}
                    index={index + 1}
                  />
                ))}
              </div>
            ) : null}
            {visibleContent ? (
              <ConversationMessageContent
                content={visibleContent}
                displayPreferences={messageDisplayPreferences}
                enableLongMessageCollapse
                forceExpanded={isSearchForceExpanded}
                expansionKey={expansionKey}
              />
            ) : null}
          </>
        )}
      </div>
      <div className="bubble-footer">
        <span className="muted-text" style={{ fontSize: "0.75rem", padding: "0 0.5rem" }}>
          {formatRelative(message.created_at)}
        </span>
        {hasFooterActionsOrMeta ? (
          <div className="bubble-footer-actions">
            {extraBranchSwitchers}
            {branchSwitcher}
            {actionTaskId ? (
              <MessageActions
                taskId={actionTaskId}
                message={message}
                onConversationChanged={onConversationChanged}
                onEditRequested={onEditRequested}
                threadCount={threadCount}
                onThreadRequested={canStartThread ? (nextMessage) => props.onThreadComposerRequested?.(nextMessage, null) : undefined}
                onThreadListRequested={canOpenThreadList ? props.onThreadListRequested : undefined}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function HistoricalMessageItem(props: HistoricalConversationItemsProps & {
  entry: Extract<ConversationDisplayEntry, { kind: "message" }>;
  extraBranchCandidates?: TaskMessage[];
}): JSX.Element {
  const { entry } = props;
  const { message } = entry;
  if (message.role === "system" && isCompactionMessage(message.content_json)) {
    return <CompactionMessageBubble message={message} renderBranchSwitcher={props.renderBranchSwitcher}
      displayPreferences={props.resolvedAssistantMessageDisplayPreferences} />;
  }
  if (message.role === "system" && isContextCheckpointMessage(message.content_json)) {
    return <ContextCheckpointMessageBubble message={message} renderBranchSwitcher={props.renderBranchSwitcher} />;
  }
  if (message.role === "system" && message.content_json.kind === "force_include_issue") {
    return (
      <div className="error-banner force-include-issue" role="alert" data-message-id={message.id}>
        {getMessageText(message)}
      </div>
    );
  }
  return (
    <StandardMessageBubble
      {...props}
      message={message}
      contentOverride={entry.contentOverride}
      isDraft={entry.draft}
      expansionId={entry.key}
      showMessageActions={entry.showActions && props.showMessageActions}
      showMessageAuthors={props.showMessageAuthors ?? false}
      onConversationChanged={entry.showActions ? props.onConversationChanged : undefined}
      onEditRequested={entry.showActions ? props.onEditRequested : undefined}
      renderBranchSwitcher={entry.showActions ? props.renderBranchSwitcher : undefined}
      extraBranchCandidates={entry.showActions ? props.extraBranchCandidates : undefined}
      threadCountsByParentMessageId={entry.showActions ? props.threadCountsByParentMessageId : undefined}
      threadSummaries={props.threadSummariesByParentMessageId?.[message.id]}
      onThreadListRequested={entry.showActions ? props.onThreadListRequested : undefined}
    />
  );
}

function renderEmptyResponseFooter(
  props: HistoricalConversationItemsProps,
  footer: TurnFallbackFooter
): JSX.Element | null {
  const branchSwitchers = props.renderBranchSwitcher
    ? footer.branchCandidates.flatMap((candidate) => {
      const node = props.renderBranchSwitcher?.(candidate);
      return node ? [<Fragment key={candidate.id}>{node}</Fragment>] : [];
    })
    : [];
  const isTurnComplete = !props.isTaskRunning || !footer.isTrailingTurn;
  const actionTaskId = isTurnComplete && props.showMessageActions && props.taskId ? props.taskId : undefined;
  if (branchSwitchers.length === 0 && !actionTaskId) {
    return null;
  }

  const message = footer.anchorMessage;
  const threadCount = props.threadCountsByParentMessageId?.[message.id] ?? 0;
  const canStartThread = message.role === "assistant" && typeof props.onThreadComposerRequested === "function";
  const canOpenThreadList = message.role === "assistant" && threadCount > 0 && typeof props.onThreadListRequested === "function";

  return (
    <div
      key={footer.key}
      className="chat-bubble assistant assistant-footer-only"
      data-message-id={message.id}
    >
      <div className="bubble-footer">
        <span className="muted-text" style={{ fontSize: "0.75rem", padding: "0 0.5rem" }}>
          {formatRelative(message.created_at)}
        </span>
        <div className="bubble-footer-actions">
          {branchSwitchers}
          {actionTaskId ? (
            <MessageActions
              taskId={actionTaskId}
              message={message}
              onConversationChanged={props.onConversationChanged}
              threadCount={threadCount}
              onThreadRequested={canStartThread ? (nextMessage) => props.onThreadComposerRequested?.(nextMessage, null) : undefined}
              onThreadListRequested={canOpenThreadList ? props.onThreadListRequested : undefined}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function renderEntryItem(
  props: HistoricalConversationItemsProps,
  item: ConversationEntryItem,
  entryCount: number,
  extraBranchCandidatesByMessageId: Map<string, TaskMessage[]>
): JSX.Element {
  const { entry, index } = item;
  if (entry.kind === "activity") {
    const key = props.historicalToolGroupDescriptorsByStartIndex.get(entry.startIndex)?.key ?? entry.key;
    // Only the trailing group of a running task is still in progress.
    const isComplete = !props.isTaskRunning || index < entryCount - 1;
    return <HistoricalActivityGroup key={item.activityPart ? `${key}:${item.activityPart}` : key} {...props}
      group={entry} groupKey={key} isComplete={isComplete} part={item.activityPart} />;
  }
  if (entry.kind === "artifact") {
    return (
      <div key={entry.key} className="chat-bubble assistant canvas-artifact-entry" data-message-id={entry.key}>
        <CanvasArtifactCard artifact={entry.artifact} />
      </div>
    );
  }
  if (entry.kind === "managed-task") {
    return <ManagedTaskCard key={entry.key} messageId={entry.key} card={entry.card} />;
  }
  if (entry.kind === "accessory") {
    return <div key={entry.key} className="conversation-accessory-entry">{entry.node}</div>;
  }
  return (
    <HistoricalMessageItem
      key={entry.key}
      {...props}
      entry={entry}
      extraBranchCandidates={extraBranchCandidatesByMessageId.get(entry.message.id)}
    />
  );
}

function buildHistoricalConversationElements(
  props: HistoricalConversationItemsProps,
  computed: {
    entries: ConversationDisplayEntry[];
    footerPlan: ReturnType<typeof buildConversationTurnFooterPlan>;
    items: ReturnType<typeof buildConversationRenderItems>;
    searchMessageIds: Set<string>;
  }
): JSX.Element[] {
  const { entries, footerPlan, items, searchMessageIds } = computed;
  const rendered: JSX.Element[] = [];
  let spanIndex = 0;
  const pushFallbackFooter = (index: number): void => {
    const footer = footerPlan.fallbackFootersBySpan.get(index);
    if (!footer) return;
    const node = renderEmptyResponseFooter(props, footer);
    if (node) rendered.push(node);
  };
  for (const item of items) {
    if (isUserRenderItem(item)) {
      pushFallbackFooter(spanIndex);
      spanIndex += 1;
    }
    rendered.push(item.kind === "fold" ? (
      <TurnWorkFoldBubble key={item.fold.key} fold={item.fold} searchMessageIds={searchMessageIds}
        expansionKey={props.taskId ? buildTaskMessageExpansionKey(props.taskId, item.fold.key) : undefined}
        renderItem={(foldedItem) => renderEntryItem(props, foldedItem, entries.length, footerPlan.extraBranchCandidatesByMessageId)} />
    ) : renderEntryItem(props, item, entries.length, footerPlan.extraBranchCandidatesByMessageId));
  }
  pushFallbackFooter(spanIndex);
  return rendered;
}

export function HistoricalConversationItems(props: HistoricalConversationItemsProps): JSX.Element[] {
  const entries = insertMessageAccessories(buildConversationDisplayEntries(props.messages), props.messageAccessories);
  const footerPlan = buildConversationTurnFooterPlan(props.messages, entries);
  const items = buildConversationRenderItems(entries, {
    foldFinishedTurns: props.foldFinishedTurns ?? false,
    isTaskRunning: props.isTaskRunning ?? false
  });
  const searchMessageIds = new Set([...(props.searchForceExpandedMessageIds ?? []),
    ...(props.searchSelectedMessageId ? [props.searchSelectedMessageId] : [])]);
  return buildHistoricalConversationElements(props, { entries, footerPlan, items, searchMessageIds });
}

function MemoizedHistoricalConversationItemsComponent(props: HistoricalConversationItemsProps): JSX.Element {
  const entries = useMemo(
    () => insertMessageAccessories(buildConversationDisplayEntries(props.messages), props.messageAccessories),
    [props.messages, props.messageAccessories]
  );
  const footerPlan = useMemo(
    () => buildConversationTurnFooterPlan(props.messages, entries),
    [props.messages, entries]
  );
  const items = useMemo(
    () => buildConversationRenderItems(entries, {
      foldFinishedTurns: props.foldFinishedTurns ?? false,
      isTaskRunning: props.isTaskRunning ?? false
    }),
    [entries, props.foldFinishedTurns, props.isTaskRunning]
  );
  const searchMessageIds = useMemo(
    () => new Set([...(props.searchForceExpandedMessageIds ?? []),
      ...(props.searchSelectedMessageId ? [props.searchSelectedMessageId] : [])]),
    [props.searchForceExpandedMessageIds, props.searchSelectedMessageId]
  );
  return <>{buildHistoricalConversationElements(props, { entries, footerPlan, items, searchMessageIds })}</>;
}

export const MemoizedHistoricalConversationItems = memo(MemoizedHistoricalConversationItemsComponent);
