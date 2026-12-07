import { useCallback } from "react";
import type { MutableRefObject } from "react";
import type { TaskMessage } from "../../../lib/types";
import type { ConversationScrollController } from "./conversationScrollController";
import { isConversationMessageInView, type ConversationTextAnchor } from "./taskDetailConversationScroll";
import type { ConversationPageLoader } from "./useConversationPageLoader";

interface UseConversationJumpsInput {
  scroll: ConversationScrollController;
  loader: ConversationPageLoader;
  messageLookup: Map<string, TaskMessage>;
  messageLookupRef: MutableRefObject<Map<string, TaskMessage>>;
  messagesRef: MutableRefObject<TaskMessage[]>;
  ensureMessageContentLoaded: (ids: string[]) => Promise<void>;
}

/** Jumps to a message, loading the window around it first when it is not mounted. */
export function useConversationJumps(input: UseConversationJumpsInput) {
  const { ensureMessageContentLoaded, loader, messageLookup, messageLookupRef, messagesRef, scroll } = input;
  const { loadConversationPage, pageLoadInFlightRef } = loader;

  const requestJumpToLoadedMessage = useCallback((
    messageId: string,
    textAnchor?: ConversationTextAnchor | null
  ) => {
    scroll.jumpTo(messageId, textAnchor);
    void ensureMessageContentLoaded([messageId]);
  }, [ensureMessageContentLoaded, scroll]);

  const jumpToMessage = useCallback((messageId: string, textAnchor?: ConversationTextAnchor | null) => {
    if (messageLookupRef.current.has(messageId)) {
      requestJumpToLoadedMessage(messageId, textAnchor);
      return;
    }

    if (pageLoadInFlightRef.current) {
      return;
    }

    void loadConversationPage({
      targetMessageId: messageId,
      showBootstrap: false,
      resetContentCache: false
    }).then(() => {
      if (messagesRef.current.some((message) => message.id === messageId)) {
        requestJumpToLoadedMessage(messageId, textAnchor);
      }
    });
  }, [loadConversationPage, requestJumpToLoadedMessage]);

  const revealMessage = useCallback((messageId: string, textAnchor?: ConversationTextAnchor | null) => {
    const feed = scroll.feedRef.current;
    if (feed && isConversationMessageInView(feed, messageId, textAnchor)) {
      return;
    }
    jumpToMessage(messageId, textAnchor);
  }, [jumpToMessage]);

  const jumpToMessageIndex = useCallback(async (messageId: string, messageIndex: number) => {
    const isLoaded = messageLookup.has(messageId);
    if (isLoaded) {
      jumpToMessage(messageId);
      return;
    }

    if (messageIndex < 0) {
      return;
    }

    const beforeIndex = messageIndex + 1;
    if (pageLoadInFlightRef.current) {
      return;
    }

    await loadConversationPage({
      beforeIndex,
      showBootstrap: false,
      resetContentCache: false
    });

    requestJumpToLoadedMessage(messageId);
  }, [jumpToMessage, loadConversationPage, messageLookup, requestJumpToLoadedMessage]);

  return { jumpToMessage, jumpToMessageIndex, revealMessage };
}
