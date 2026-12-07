import { useCallback } from "react";
import type {
  UseTaskDetailConversationOptions,
  UseTaskDetailConversationResult
} from "./taskDetailConversationTypes";
import { useConversationJumps } from "./useConversationJumps";
import { useConversationMessageContent } from "./useConversationMessageContent";
import { useConversationPageLoader } from "./useConversationPageLoader";
import { useConversationPaging } from "./useConversationPaging";
import { useConversationScrollState } from "./useConversationScrollState";
import { useConversationTaskReload } from "./useConversationTaskReload";
import { useConversationTopbar } from "./useConversationTopbar";
import { useConversationWindowState } from "./useConversationWindowState";

export function useTaskDetailConversation(
  options: UseTaskDetailConversationOptions
): UseTaskDetailConversationResult {
  const { api, taskId } = options;
  const windowState = useConversationWindowState();
  const { messages, messagePage, resetWindow } = windowState;
  const content = useConversationMessageContent({
    api,
    taskId,
    messages,
    setMessages: windowState.setMessages,
    messageLookupRef: windowState.messageLookupRef,
    messageIdsRef: windowState.messageIdsRef
  });
  const { resetMessageContent } = content;
  const loader = useConversationPageLoader({ api, taskId, windowState, content });
  const scrollState = useConversationScrollState(messagePage.has_newer);
  const { resetScrollState, scroll } = scrollState;
  const { topbarCollapsed, setTopbarCollapsed } = useConversationTopbar(options.isMobileViewport);

  const resetConversationView = useCallback(() => {
    resetWindow();
    resetMessageContent();
    resetScrollState();
    setTopbarCollapsed(false);
  }, [resetMessageContent, resetScrollState, resetWindow]);

  useConversationTaskReload({
    taskId,
    activeLeafMessageId: options.activeLeafMessageId,
    refreshVersion: options.refreshVersion,
    loader,
    resetConversationView
  });

  const paging = useConversationPaging({
    activeTab: options.activeTab,
    isMobileViewport: options.isMobileViewport,
    messageCount: messages.length,
    messagePage,
    loader,
    scrollState,
    setTopbarCollapsed
  });

  const jumps = useConversationJumps({
    scroll,
    loader,
    messageLookup: windowState.messageLookup,
    messageLookupRef: windowState.messageLookupRef,
    messagesRef: windowState.messagesRef,
    ensureMessageContentLoaded: content.ensureMessageContentLoaded
  });

  return {
    messages: content.visibleMessages,
    outlineMessages: messages,
    branchOptionsByMessageId: windowState.branchOptionsByMessageId,
    hydratedMessageIds: content.hydratedMessageIds,
    isConversationBootstrapping: loader.isConversationBootstrapping,
    isConversationPageLoading: loader.isConversationPageLoading,
    conversationPageLoadDirection: loader.conversationPageLoadDirection,
    chatFeedRef: scroll.feedRef,
    messagePage,
    topbarCollapsed,
    isNearBottom: scrollState.isNearBottom,
    expandTopbar: () => setTopbarCollapsed(false),
    activateConversationTab: paging.scrollToBottom,
    scrollToBottom: paging.scrollToBottom,
    handleConversationScroll: paging.handleConversationScroll,
    handleConversationWheel: paging.handleConversationWheel,
    handleToolGroupExpandRequested: content.handleToolGroupExpandRequested,
    loadOlderMessages: paging.loadOlderMessages,
    jumpToMessage: jumps.jumpToMessage,
    jumpToMessageIndex: jumps.jumpToMessageIndex,
    revealMessage: jumps.revealMessage
  };
}
