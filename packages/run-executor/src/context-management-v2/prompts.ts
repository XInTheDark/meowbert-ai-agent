import type { ContextManagementV2State } from "./types.js";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import { CONTINUITY_NOTE_MAX_BYTES, CONTINUITY_NOTE_PATH, formatNoteLimit, LOG_NOTE_PATH } from "./note-paths.js";

const NOTES_INDEX_MAX_BYTES = 4_000;

function buildHistoryAccessGuidance(options: { historySearch: boolean; historyFiles: boolean }): string {
  const search = options.historySearch ? " When you don't know the exact text, find it with history_search." : "";
  if (!options.historyFiles) {
    return `Every context window of this task is kept. When a previous context window ID is present, a reset occurred. Read the checkpoint, then recover missing exact material with history_read_item, using a window ID with an item ID or call_number.${search}`;
  }
  return `Every context window of this task is a read-only JSONL file in $TASK_HISTORY_DIR, named \`<ordinal>-<window id>.jsonl\`, with one line per item: \`id\`, \`call_number\`, \`role\`, \`type\`, \`tool\` and \`content\`. Read them with rg, jq or sed. When a previous context window ID is present, a reset occurred. Read the checkpoint, then recover missing exact material from the history files, for example \`rg <item id> $TASK_HISTORY_DIR\`.${search}`;
}

// Fixed for a run: history_search is offered only when the admin has session history search on, and
// history files need a shell, which the Project Master never gets. With Full idle compaction, a pause
// that outlasts the prompt cache clears the window, so long waits need the checkpoint saved first.
export function buildContextWindowGuidance(options: {
  historySearch: boolean;
  historyFiles: boolean;
  clearAfterPauseSeconds: number | null;
  replaceCalls?: boolean;
}): string {
  const pause = options.clearAfterPauseSeconds !== null
    ? `\n\nA pause longer than ${Math.round(options.clearAfterPauseSeconds / 60)} minutes, such as a long wait, clears this window before your next turn. Update the checkpoint before you start one.`
    : "";
  const replaceCalls = options.replaceCalls !== false
    ? "Keep the window lean with context_replace_calls. When you finish a stretch of work whose raw output you no longer need, such as exploring part of a codebase or reading material, replace those calls with the key findings and any exact snippets you will reuse. Do it right after them, never for calls far back in the window. "
    : "";
  return `<context_window_guidance>
For tasks that may span context windows, keep two notes:

- \`${CONTINUITY_NOTE_PATH}\` is the current state of the task: the goal, what the user has settled, the plan, work in progress and who is doing it, and next steps. Include the window ID and item ID of every user request you are still working on. A new window opens with this note in full, so rewrite it with notes_write_file whenever the state changes, and remove what is finished or no longer true. Writes over ${formatNoteLimit(CONTINUITY_NOTE_MAX_BYTES)} are refused.
- \`${LOG_NOTE_PATH}\` is the running record: what you did and found, with the window and item IDs or call numbers of important requests, actions and tool calls. Append to it as you work so details are not lost. It is not loaded into new windows; read or search it when you need something from it.

User and developer items have an item id \`[id: ...]\` immediately after their content, and every tool output starts with its \`call_number\`. A new window opens with \`${CONTINUITY_NOTE_PATH}\` and your recent user messages, which may already be handled, so check the checkpoint before acting on them. Other notes are only listed by name.${pause}

${replaceCalls}The \`context\` string in each tool result shows how many tokens are left in this window. Once the token budget is exhausted, the current window is unavailable and recovery is through notes and the context history.

${buildHistoryAccessGuidance(options)}

Treat notes and the context history as internal bookkeeping. Do not mention them in user-facing messages.
</context_window_guidance>`;
}

export function truncateUtf8(value: string, maxBytes: number): string {
  const buffer = Buffer.from(value, "utf8");
  if (buffer.length <= maxBytes) {
    return value;
  }
  let truncated = buffer.subarray(0, maxBytes).toString("utf8");
  while (Buffer.byteLength(truncated, "utf8") > maxBytes) {
    truncated = truncated.slice(0, -1);
  }
  return truncated;
}

// How much of a cut-off first line may be dropped to start the tail at a line boundary.
const TAIL_LINE_SKIP_MAX_CHARS = 4_000;

// The end of the text within maxBytes, starting at a line boundary when one is in reach. A very long
// first line is kept from the cut rather than dropped whole.
export function tailUtf8Lines(value: string, maxBytes: number): string {
  const buffer = Buffer.from(value, "utf8");
  if (buffer.length <= maxBytes) return value;
  let tail = buffer.subarray(buffer.length - maxBytes).toString("utf8").replace(/^\uFFFD+/, "");
  const lineStart = tail.indexOf("\n");
  if (lineStart >= 0 && lineStart < tail.length - 1 && lineStart <= TAIL_LINE_SKIP_MAX_CHARS) tail = tail.slice(lineStart + 1);
  return tail;
}

export function buildContextWindowPrompt(input: {
  state: ContextManagementV2State;
  agentName: string;
  threadHint: string | null;
}): string {
  const lines = [
    "<context_window>",
    `Agent name: ${input.agentName}`,
    `First context window id: ${input.state.firstWindowId}`,
    `Current context window id: ${input.state.windowId}`
  ];
  if (input.state.previousWindowId) {
    lines.push(`Previous context window id: ${input.state.previousWindowId}`);
  }
  if (input.threadHint) {
    lines.push(input.threadHint);
  }
  lines.push("</context_window>");
  return lines.join("\n");
}

export function buildThreadHint(input: {
  continuity: string | null;
  index: Array<{ path: string; size: number; updatedAt: string }>;
}): string | null {
  const lines: string[] = [];
  if (input.continuity) {
    const bytes = Buffer.byteLength(input.continuity, "utf8");
    if (bytes <= CONTINUITY_NOTE_MAX_BYTES) {
      lines.push(`${CONTINUITY_NOTE_PATH}:`, input.continuity);
    } else {
      // Written before the limit existed. Its newest part is the closest to the current state.
      lines.push(
        `${CONTINUITY_NOTE_PATH} is ${bytes.toLocaleString("en-US")} bytes, over its ${formatNoteLimit(CONTINUITY_NOTE_MAX_BYTES)} limit, so only its end is shown. Rewrite it as the current state before you continue.`,
        tailUtf8Lines(input.continuity, CONTINUITY_NOTE_MAX_BYTES)
      );
    }
  }
  if (input.index.length > 0) {
    const index = input.index.map((entry) => `${entry.path} (${entry.size} bytes, ${entry.updatedAt})`);
    lines.push(truncateUtf8(["Available notes:", ...index].join("\n"), NOTES_INDEX_MAX_BYTES));
  }
  return lines.length > 0 ? lines.join("\n") : null;
}

export function buildContextReminder(tokensLeft: number): string {
  return `<context_window_reminder>\nYour current context window is nearly exhausted; only ${tokensLeft} tokens remain. Before starting a new context window, rewrite the note ${CONTINUITY_NOTE_PATH} as the current state: the goal, what the user has settled, work in progress, next steps, and the window and item IDs of user requests you are still working on. Append anything else worth keeping to ${LOG_NOTE_PATH}. Future context windows will not automatically include this conversation. After saving your state, call new_context to continue in a fresh context window.\n</context_window_reminder>`;
}

const CONTEXT_EXHAUSTED_OPENING = "<context_window_reminder>\nThe current context window is exhausted.";

export const CONTEXT_EXHAUSTED_FALLBACK = `${CONTEXT_EXHAUSTED_OPENING} Do not continue the task or give a final answer in this window. The next window will not automatically include this conversation. Rewrite the note ${CONTINUITY_NOTE_PATH} now with one notes_write_file call, as the current state of the task: the goal, what the user has settled, work in progress, next steps, and the window and item IDs of user requests you are still working on. Keep it under ${formatNoteLimit(CONTINUITY_NOTE_MAX_BYTES)}. After the notes result returns, call new_context; do not use any tools other than notes and new_context.
</context_window_reminder>`;

export function getContextBudgetPromptState(items: ResponseInputItem[]): { reminderSent: boolean; fallbackSent: boolean } {
  const prompts = items.flatMap((item) => {
    const record = item as { role?: string; content?: unknown };
    return record.role === "developer" && typeof record.content === "string" ? [record.content] : [];
  });
  return {
    reminderSent: prompts.some((text) => text.startsWith("<context_window_reminder>")),
    fallbackSent: prompts.some((text) => text.startsWith(CONTEXT_EXHAUSTED_OPENING))
  };
}
