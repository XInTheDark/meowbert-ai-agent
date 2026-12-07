import type { TaskConversationPageResponse } from "../../../lib/types";
import { takePrefetchedTaskConversation } from "../../../task/taskConversationPrefetch";
import { MESSAGE_CHUNK_SIZE, MESSAGE_OLDER_CHUNK_SIZE } from "./taskDetailConstants";

export interface ConversationPageRequest {
  direction?: "older" | "newer";
  beforeIndex?: number;
  afterIndex?: number;
  targetMessageId?: string;
  activeLeafMessageId?: string | null;
  showBootstrap?: boolean;
  resetContentCache?: boolean;
}

export function buildConversationSearchParams(input?: ConversationPageRequest): URLSearchParams {
  const searchParams = new URLSearchParams();
  searchParams.set("limit", String(input?.direction === "older" ? MESSAGE_OLDER_CHUNK_SIZE : MESSAGE_CHUNK_SIZE));
  if (typeof input?.beforeIndex === "number") {
    searchParams.set("beforeIndex", String(input.beforeIndex));
  }
  if (typeof input?.afterIndex === "number") {
    searchParams.set("afterIndex", String(input.afterIndex));
  }
  if (typeof input?.targetMessageId === "string" && input.targetMessageId.length > 0) {
    searchParams.set("targetMessageId", input.targetMessageId);
  }
  if (typeof input?.activeLeafMessageId === "string" && input.activeLeafMessageId.length > 0) {
    searchParams.set("activeLeafMessageId", input.activeLeafMessageId);
  }
  return searchParams;
}

// A prefetched first page counts only when it landed on the branch this load asks for.
export async function takeMatchingPrefetch(
  taskId: string,
  activeLeafMessageId: string | null
): Promise<TaskConversationPageResponse | null> {
  const prefetched = takePrefetchedTaskConversation(taskId);
  const response = prefetched ? await prefetched.catch(() => null) : null;
  if (!response) return null;
  return !activeLeafMessageId || response.active_leaf_message_id === activeLeafMessageId ? response : null;
}
