import { useCallback, useRef, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { TaskConversationPageResponse, TaskMessage } from "../../../lib/types";
import { collectConversationHydrationIds } from "../../../task/taskDetailWindowing";
import { normalizeBranchOptions } from "./conversationBranchOptions";
import { cacheConversationMessages, getCachedConversationPage } from "./conversationPageCache";
import { buildConversationSearchParams, takeMatchingPrefetch, type ConversationPageRequest } from "./conversationPageRequest";
import { getVisibleMessagePage, mergeNewerMessages, mergeOlderMessages } from "./conversationWindowMerge";
import type { ConversationMessageContent } from "./useConversationMessageContent";
import type { ConversationWindowState } from "./useConversationWindowState";

function applyPageToWindow(
  windowState: ConversationWindowState,
  content: ConversationMessageContent,
  response: TaskConversationPageResponse,
  input?: ConversationPageRequest
): void {
  const normalizedBranchOptions = normalizeBranchOptions(response.branch_options);
  windowState.setBranchOptionsByMessageId((current) => {
    if (input?.direction === "older" || input?.direction === "newer") {
      return {
        ...current,
        ...normalizedBranchOptions
      };
    }
    return normalizedBranchOptions;
  });

  if (input?.direction) {
    const merge = input.direction === "older" ? mergeOlderMessages : mergeNewerMessages;
    const nextMessages = merge(windowState.messagesRef.current, response.messages);
    windowState.messagesRef.current = nextMessages;
    windowState.setMessages(nextMessages);
    windowState.setMessagePage(getVisibleMessagePage({
      responsePage: response.message_page,
      visibleMessageCount: nextMessages.length,
      direction: input.direction
    }));
    return;
  }

  windowState.messagesRef.current = response.messages;
  windowState.setMessages(response.messages);
  windowState.setMessagePage(response.message_page);
  if (input?.resetContentCache !== false) {
    content.clearContentCache();
  }
}

// The newest page carries the full output of trailing tool calls, saving a follow-up request.
function hydratePageToolContent(
  content: ConversationMessageContent,
  response: TaskConversationPageResponse
): void {
  const includedContent = response.tool_message_contents ?? [];
  content.storeHydratedMessageContent(includedContent);
  const includedContentIds = new Set(includedContent.map((message) => message.id));
  const hydrationIds = collectConversationHydrationIds(
    response.messages.map((message) => message.id),
    new Map(response.messages.map((message) => [message.id, message])),
    content.requestedToolMessageIdsRef.current,
    { includeTrailingTools: !response.message_page.has_newer }
  ).filter((messageId) => !includedContentIds.has(messageId));
  void content.ensureMessageContentLoaded(hydrationIds);
}

interface UseConversationPageLoaderInput {
  api: ApiClient;
  taskId: string;
  windowState: ConversationWindowState;
  content: ConversationMessageContent;
}

/**
 * Loads conversation pages: a whole window around the latest message, a target message or a
 * branch leaf, or one more older or newer page served from the index cache when it can be.
 */
export function useConversationPageLoader(input: UseConversationPageLoaderInput) {
  const { api, content, taskId, windowState } = input;
  const { ensureMessageContentLoaded, storeHydratedMessageContent } = content;
  const [isConversationBootstrapping, setIsConversationBootstrapping] = useState(true);
  const [isConversationPageLoading, setIsConversationPageLoading] = useState(false);
  const [conversationPageLoadDirection, setConversationPageLoadDirection] = useState<"older" | "newer" | null>(null);
  const requestKeyRef = useRef("");
  const pageLoadInFlightRef = useRef(false);
  const conversationMessageCacheRef = useRef<Map<number, TaskMessage>>(new Map());
  const conversationMessageCacheTotalItemsRef = useRef(0);
  const loadedTaskIdRef = useRef<string | null>(null);
  const loadedActiveLeafMessageIdRef = useRef<string | null>(null);

  const loadConversationPage = useCallback(async (request?: ConversationPageRequest) => {
    if (!taskId) {
      return;
    }

    const isWindowReload = !request?.direction;
    const showBootstrap = isWindowReload && request?.showBootstrap !== false;
    if (!isWindowReload && pageLoadInFlightRef.current) {
      return;
    }

    pageLoadInFlightRef.current = true;
    if (showBootstrap) {
      setIsConversationBootstrapping(true);
    } else if (!isWindowReload) {
      setIsConversationPageLoading(true);
      setConversationPageLoadDirection(request.direction ?? null);
    }

    const searchParams = buildConversationSearchParams(request);
    const requestKey = `${taskId}:${searchParams.toString()}`;
    requestKeyRef.current = requestKey;
    const cachedPage = request?.direction
      ? getCachedConversationPage({
        cache: conversationMessageCacheRef.current,
        totalItems: conversationMessageCacheTotalItemsRef.current,
        direction: request.direction,
        beforeIndex: request.beforeIndex,
        afterIndex: request.afterIndex
      })
      : null;

    try {
      const response = cachedPage
        ?? (showBootstrap ? await takeMatchingPrefetch(taskId, request?.activeLeafMessageId ?? null) : null)
        ?? await api.get<TaskConversationPageResponse>(
          `/api/tasks/${taskId}/conversation?${searchParams.toString()}`
        );
      if (!cachedPage && requestKeyRef.current !== requestKey) {
        return;
      }
      if (isWindowReload) {
        conversationMessageCacheRef.current.clear();
      }
      cacheConversationMessages(conversationMessageCacheRef.current, response, request?.direction);
      conversationMessageCacheTotalItemsRef.current = response.message_page.total_items;
      loadedTaskIdRef.current = taskId;
      loadedActiveLeafMessageIdRef.current = response.active_leaf_message_id
        ?? loadedActiveLeafMessageIdRef.current;
      applyPageToWindow(windowState, content, response, request);
      hydratePageToolContent(content, response);
    } catch (err) {
      console.error(err);
    } finally {
      pageLoadInFlightRef.current = false;
      if (showBootstrap) {
        setIsConversationBootstrapping(false);
      }
      if (!isWindowReload) {
        setIsConversationPageLoading(false);
        setConversationPageLoadDirection(null);
      }
    }
  }, [api, ensureMessageContentLoaded, storeHydratedMessageContent, taskId]);

  /** Forgets the previous task's cached pages before the first page of `nextTaskId` loads. */
  const resetLoadedTask = useCallback((nextTaskId: string) => {
    loadedTaskIdRef.current = nextTaskId || null;
    loadedActiveLeafMessageIdRef.current = null;
    conversationMessageCacheRef.current.clear();
    conversationMessageCacheTotalItemsRef.current = 0;
  }, []);

  return {
    isConversationBootstrapping,
    isConversationPageLoading,
    conversationPageLoadDirection,
    pageLoadInFlightRef,
    loadedTaskIdRef,
    loadedActiveLeafMessageIdRef,
    loadConversationPage,
    resetLoadedTask
  };
}

export type ConversationPageLoader = ReturnType<typeof useConversationPageLoader>;
