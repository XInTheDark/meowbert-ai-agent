import type { TaskConversationPageResponse, TaskMessage } from "../../../lib/types";
import { MESSAGE_CACHE_MAX_ITEMS, MESSAGE_CHUNK_SIZE, MESSAGE_OLDER_CHUNK_SIZE } from "./taskDetailConstants";

/** Remembers a loaded page's messages by conversation index, evicting from the far end of travel. */
export function cacheConversationMessages(
  cache: Map<number, TaskMessage>,
  response: TaskConversationPageResponse,
  direction?: "older" | "newer"
): void {
  response.messages.forEach((message, offset) => {
    cache.set(response.message_page.start_index + offset, message);
  });

  while (cache.size > MESSAGE_CACHE_MAX_ITEMS) {
    const indexes = Array.from(cache.keys());
    const indexToDelete = direction === "older"
      ? Math.max(...indexes)
      : Math.min(...indexes);
    cache.delete(indexToDelete);
  }
}

/** The next older or newer page served from the cache, or null when any message in it is missing. */
export function getCachedConversationPage(input: {
  cache: Map<number, TaskMessage>;
  totalItems: number;
  direction: "older" | "newer";
  beforeIndex?: number;
  afterIndex?: number;
}): TaskConversationPageResponse | null {
  const startIndex = input.direction === "older"
    ? Math.max(0, (input.beforeIndex ?? 0) - MESSAGE_OLDER_CHUNK_SIZE)
    : Math.max(0, (input.afterIndex ?? -1) + 1);
  const endIndex = input.direction === "older"
    ? Math.max(0, input.beforeIndex ?? 0)
    : Math.min(input.totalItems, startIndex + MESSAGE_CHUNK_SIZE);
  const messages: TaskMessage[] = [];

  for (let index = startIndex; index < endIndex; index += 1) {
    const message = input.cache.get(index);
    if (!message) {
      return null;
    }
    messages.push(message);
  }

  return {
    active_leaf_message_id: null,
    messages,
    message_page: {
      start_index: startIndex,
      end_index: endIndex,
      total_items: input.totalItems,
      has_older: startIndex > 0,
      has_newer: endIndex < input.totalItems
    },
    branch_options: {}
  };
}
