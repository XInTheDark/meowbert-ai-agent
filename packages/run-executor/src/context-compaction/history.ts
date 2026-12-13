import { asText } from "../agent/utils.js";
import {
  COMPACTION_MARKER_KIND,
  MAX_SERIALIZED_ITEM_CHARS,
  truncate,
  type TaskMessageRow
} from "./shared.js";

function isCompactionMessagePayload(payload: Record<string, unknown>): boolean {
  return payload.kind === COMPACTION_MARKER_KIND || payload.kind === "context_checkpoint" || payload.kind === "context_recovery";
}

export function getMessagesAfterLatestCompaction(messages: TaskMessageRow[]): TaskMessageRow[] {
  let lastCompactionIndex = -1;

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    if (message.role !== "system") {
      continue;
    }

    if (!isCompactionMessagePayload(message.content_json)) {
      continue;
    }

    lastCompactionIndex = index;
  }

  if (lastCompactionIndex < 0) {
    return messages;
  }

  return messages.slice(lastCompactionIndex);
}

export function isCompactionSystemMessage(message: TaskMessageRow): boolean {
  if (message.role !== "system") {
    return false;
  }

  return isCompactionMessagePayload(message.content_json);
}

export function getVisibleMessagesForContextClear(messages: TaskMessageRow[]): TaskMessageRow[] {
  return messages.filter((message) => !isCompactionSystemMessage(message));
}

// The retired v1 context management ended a task's history with a summary marker (a compaction, or a
// checkpoint that compacted, trimmed or cleared). Context windows only write rollover checkpoints.
function isLegacySummaryMarker(message: TaskMessageRow): boolean {
  const payload = message.content_json;
  return payload.kind === COMPACTION_MARKER_KIND
    || (payload.kind === "context_checkpoint" && payload.action !== "rollover");
}

// A rollover or recovery marker opens a window that keeps its own history, so the seed starts after
// it. A task last compacted under v1 starts its first window from that summary instead.
export function getMessagesForActiveContextWindow(messages: TaskMessageRow[]): TaskMessageRow[] {
  const recent = getMessagesAfterLatestCompaction(messages);
  const [first] = recent;
  if (first && isCompactionSystemMessage(first) && !isLegacySummaryMarker(first)) {
    return recent.slice(1);
  }
  return recent;
}

export function serializeTaskMessagesForDebug(messages: TaskMessageRow[]): string {
  if (messages.length === 0) {
    return "(no task messages)";
  }

  return messages
    .map((message, index) => {
      const role = message.role;
      const text = truncate(asText(message.content_json), MAX_SERIALIZED_ITEM_CHARS);
      return `${index + 1}. [role=${role}]\n${text}`;
    })
    .join("\n\n");
}
