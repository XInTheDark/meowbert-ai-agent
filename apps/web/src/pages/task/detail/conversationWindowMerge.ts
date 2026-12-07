import type { TaskConversationPageInfo, TaskMessage } from "../../../lib/types";
import { MESSAGE_MAX_WINDOW_ITEMS } from "./taskDetailConstants";

/** Prepends an older page, dropping duplicates and capping the window from the newer end. */
export function mergeOlderMessages(current: TaskMessage[], incoming: TaskMessage[]): TaskMessage[] {
  const seen = new Set(current.map((message) => message.id));
  const prepended = incoming.filter((message) => !seen.has(message.id));
  const merged = [...prepended, ...current];
  if (merged.length <= MESSAGE_MAX_WINDOW_ITEMS) {
    return merged;
  }
  return merged.slice(0, MESSAGE_MAX_WINDOW_ITEMS);
}

/** Appends a newer page, dropping duplicates and capping the window from the older end. */
export function mergeNewerMessages(current: TaskMessage[], incoming: TaskMessage[]): TaskMessage[] {
  const seen = new Set(current.map((message) => message.id));
  const appended = incoming.filter((message) => !seen.has(message.id));
  const merged = [...current, ...appended];
  if (merged.length <= MESSAGE_MAX_WINDOW_ITEMS) {
    return merged;
  }
  return merged.slice(Math.max(0, merged.length - MESSAGE_MAX_WINDOW_ITEMS));
}

/** The page bounds of the merged window, anchored to the end the page was loaded from. */
export function getVisibleMessagePage(input: {
  responsePage: TaskConversationPageInfo;
  visibleMessageCount: number;
  direction?: "older" | "newer";
}): TaskConversationPageInfo {
  if (input.direction === "older") {
    const startIndex = input.responsePage.start_index;
    const endIndex = Math.min(input.responsePage.total_items, startIndex + input.visibleMessageCount);
    return {
      ...input.responsePage,
      start_index: startIndex,
      end_index: endIndex,
      has_older: startIndex > 0,
      has_newer: endIndex < input.responsePage.total_items
    };
  }

  if (input.direction === "newer") {
    const endIndex = input.responsePage.end_index;
    const startIndex = Math.max(0, endIndex - input.visibleMessageCount);
    return {
      ...input.responsePage,
      start_index: startIndex,
      end_index: endIndex,
      has_older: startIndex > 0,
      has_newer: endIndex < input.responsePage.total_items
    };
  }

  return input.responsePage;
}
