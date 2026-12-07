import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TaskConversationBranchOption, TaskConversationPageInfo, TaskMessage } from "../../../lib/types";

function createEmptyMessagePage(): TaskConversationPageInfo {
  return {
    start_index: 0,
    end_index: 0,
    total_items: 0,
    has_older: false,
    has_newer: false
  };
}

/**
 * The mounted window of conversation messages, its page bounds and branch options. The refs mirror
 * the latest window for callbacks that run between renders.
 */
export function useConversationWindowState() {
  const [messages, setMessages] = useState<TaskMessage[]>([]);
  const [branchOptionsByMessageId, setBranchOptionsByMessageId] = useState<Record<string, TaskConversationBranchOption>>({});
  const [messagePage, setMessagePage] = useState<TaskConversationPageInfo>(createEmptyMessagePage);
  const messageLookupRef = useRef<Map<string, TaskMessage>>(new Map());
  const messageIdsRef = useRef<string[]>([]);
  const messagesRef = useRef<TaskMessage[]>([]);

  const messageLookup = useMemo(() => new Map(messages.map((message) => [message.id, message])), [messages]);
  const messageIds = useMemo(() => messages.map((message) => message.id), [messages]);

  useEffect(() => {
    messageLookupRef.current = messageLookup;
    messageIdsRef.current = messageIds;
    messagesRef.current = messages;
  }, [messageIds, messageLookup]);

  const resetWindow = useCallback(() => {
    messagesRef.current = [];
    setMessages([]);
    setBranchOptionsByMessageId({});
    setMessagePage(createEmptyMessagePage());
  }, []);

  return {
    messages,
    setMessages,
    branchOptionsByMessageId,
    setBranchOptionsByMessageId,
    messagePage,
    setMessagePage,
    messageLookup,
    messageLookupRef,
    messageIdsRef,
    messagesRef,
    resetWindow
  };
}

export type ConversationWindowState = ReturnType<typeof useConversationWindowState>;
