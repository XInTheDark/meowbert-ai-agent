import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import type { ApiClient } from "../../../lib/api";
import type { TaskMessage, TaskMessageContentBatchResponse } from "../../../lib/types";
import { MESSAGE_CACHE_MAX_ITEMS } from "./taskDetailConstants";

function trimMessageCache(
  order: string[],
  next: Record<string, TaskMessage>,
  pinnedMessageIds: string[]
): void {
  const pinned = new Set<string>(pinnedMessageIds);
  let guard = 0;

  while (order.length > MESSAGE_CACHE_MAX_ITEMS && guard < order.length + 2) {
    guard += 1;
    const candidate = order[0];
    if (!candidate) {
      break;
    }

    if (pinned.has(candidate)) {
      order.push(order.shift() ?? candidate);
      continue;
    }

    order.shift();
    delete next[candidate];
  }
}

interface UseConversationMessageContentInput {
  api: ApiClient;
  taskId: string;
  messages: TaskMessage[];
  setMessages: Dispatch<SetStateAction<TaskMessage[]>>;
  messageLookupRef: MutableRefObject<Map<string, TaskMessage>>;
  messageIdsRef: MutableRefObject<string[]>;
}

/**
 * Full content of tool messages, which conversation pages list without their output. Content is
 * fetched on demand, kept in a bounded cache and swapped into the mounted messages.
 */
export function useConversationMessageContent(input: UseConversationMessageContentInput) {
  const { api, messageIdsRef, messageLookupRef, messages, setMessages, taskId } = input;
  const [messageContentById, setMessageContentById] = useState<Record<string, TaskMessage>>({});
  const requestedToolMessageIdsRef = useRef<Set<string>>(new Set());
  const messageContentFetchInFlightRef = useRef<Set<string>>(new Set());
  const messageContentCacheOrderRef = useRef<string[]>([]);
  const messageContentByIdRef = useRef<Record<string, TaskMessage>>({});

  useEffect(() => {
    messageContentByIdRef.current = messageContentById;
  }, [messageContentById]);

  const storeHydratedMessageContent = useCallback((items: TaskMessage[]) => {
    if (items.length === 0) {
      return;
    }

    const hydratedById = new Map(items.map((message) => [message.id, message]));
    setMessageContentById((current) => {
      const next = { ...current };
      const order = messageContentCacheOrderRef.current;
      for (const message of items) {
        next[message.id] = message;
        const existingIndex = order.indexOf(message.id);
        if (existingIndex >= 0) {
          order.splice(existingIndex, 1);
        }
        order.push(message.id);
      }

      trimMessageCache(order, next, messageIdsRef.current);
      messageContentByIdRef.current = next;
      return next;
    });

    setMessages((current) => current.map((message) => {
      const hydrated = hydratedById.get(message.id);
      if (!hydrated || message.role !== "tool") {
        return message;
      }
      return hydrated;
    }));
  }, []);

  const ensureMessageContentLoaded = useCallback(async (ids: string[]) => {
    if (!taskId || ids.length === 0) {
      return;
    }

    const missingIds = ids.filter((messageId) => {
      const inlineMessage = messageLookupRef.current.get(messageId);
      if (inlineMessage && inlineMessage.role !== "tool") {
        return false;
      }
      if (messageContentByIdRef.current[messageId]) {
        return false;
      }
      if (messageContentFetchInFlightRef.current.has(messageId)) {
        return false;
      }
      return true;
    });

    if (missingIds.length === 0) {
      return;
    }

    for (const messageId of missingIds) {
      messageContentFetchInFlightRef.current.add(messageId);
    }

    try {
      const response = await api.post<TaskMessageContentBatchResponse>(
        `/api/tasks/${taskId}/messages/content`,
        { ids: missingIds }
      );
      storeHydratedMessageContent(response.items);
    } catch (err) {
      console.error(err);
    } finally {
      for (const messageId of missingIds) {
        messageContentFetchInFlightRef.current.delete(messageId);
      }
    }
  }, [api, taskId, storeHydratedMessageContent]);

  const handleToolGroupExpandRequested = useCallback((toolMessageIds: string[]) => {
    const nextIds: string[] = [];
    for (const messageId of toolMessageIds) {
      if (requestedToolMessageIdsRef.current.has(messageId)) {
        continue;
      }
      requestedToolMessageIdsRef.current.add(messageId);
      nextIds.push(messageId);
    }

    if (nextIds.length === 0) {
      return;
    }

    void ensureMessageContentLoaded(nextIds);
  }, [ensureMessageContentLoaded]);

  const clearContentCache = useCallback(() => {
    setMessageContentById({});
    messageContentByIdRef.current = {};
    messageContentCacheOrderRef.current = [];
  }, []);

  const resetMessageContent = useCallback(() => {
    clearContentCache();
    messageContentFetchInFlightRef.current.clear();
    requestedToolMessageIdsRef.current = new Set();
  }, [clearContentCache]);

  const hydratedMessageIds = useMemo(() => {
    const hydratedIds = new Set(Object.keys(messageContentById));
    for (const message of messages) {
      if (message.role !== "tool") {
        hydratedIds.add(message.id);
      }
    }
    return hydratedIds;
  }, [messageContentById, messages]);

  const visibleMessages = useMemo(
    () => messages.map((message) => {
      if (message.role !== "tool") {
        return message;
      }
      return messageContentById[message.id] ?? message;
    }),
    [messageContentById, messages]
  );

  return {
    hydratedMessageIds,
    visibleMessages,
    requestedToolMessageIdsRef,
    storeHydratedMessageContent,
    ensureMessageContentLoaded,
    handleToolGroupExpandRequested,
    clearContentCache,
    resetMessageContent
  };
}

export type ConversationMessageContent = ReturnType<typeof useConversationMessageContent>;
