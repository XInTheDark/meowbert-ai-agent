import type { ConversationDisplayEntry } from "./conversationActivityEntries";
import { formatElapsedDuration } from "./shared";

export interface TurnWorkFold {
  key: string;
  title: string;
  callCount: number;
  // Activity groups inside the fold leave their notices outside it.
  items: ConversationEntryItem[];
}

export interface ConversationEntryItem {
  kind: "entry";
  entry: ConversationDisplayEntry;
  index: number;
  activityPart?: "tools" | "notices";
}

// Rendered in order: a fold, the outputs and notices it keeps visible, then the turn's answer.
export type ConversationRenderItem = ConversationEntryItem | { kind: "fold"; fold: TurnWorkFold };

type MessageEntry = Extract<ConversationDisplayEntry, { kind: "message" }>;

function isUserEntry(entry: ConversationDisplayEntry): boolean {
  return entry.kind === "message" && entry.message.role === "user";
}

// A run's delivered answer, as opposed to an update sent while the run kept working.
function isDeliveredAnswer(entry: ConversationDisplayEntry): boolean {
  return entry.kind === "message" && entry.message.role === "assistant"
    && (entry.postedAnswer === true || entry.message.display?.delivers_answer === true) && entry.draft !== true;
}

// Widens an answer at `index` over the other segments of the same message and the artifacts shown with it.
function getAnswerRange(entries: ConversationDisplayEntry[], index: number, floor: number): { start: number; end: number } {
  const answerId = (entries[index] as MessageEntry).message.id;
  const belongs = (entry: ConversationDisplayEntry) => entry.kind === "message" && entry.message.id === answerId;
  let start = index;
  while (start > floor && (entries[start - 1].kind === "artifact" || belongs(entries[start - 1]))) start -= 1;
  let end = index + 1;
  while (end < entries.length && belongs(entries[end])) end += 1;
  return { start, end };
}

function findLastAssistantMessage(entries: ConversationDisplayEntry[], start: number, end: number): number {
  for (let index = end - 1; index >= start; index -= 1) {
    const entry = entries[index];
    if (entry.kind === "message" && entry.message.role === "assistant") return index;
  }
  return -1;
}

function getFoldTitle(from: ConversationDisplayEntry, to: MessageEntry): string {
  if (from.kind !== "message") {
    return "Worked";
  }
  const durationMs = new Date(to.message.created_at).getTime() - new Date(from.message.created_at).getTime();
  return Number.isFinite(durationMs) && durationMs > 0 ? `Worked for ${formatElapsedDuration(durationMs)}` : "Worked";
}

function passthrough(entries: ConversationDisplayEntry[], from: number, to: number): ConversationEntryItem[] {
  return entries.slice(from, to).map((entry, offset) => ({ kind: "entry", entry, index: from + offset }));
}

// Folds the work in [workStart, workEnd) that led to the answer at `answerIndex`. Artifacts, notices
// and managed-task cards stay visible after the fold.
function foldWork(entries: ConversationDisplayEntry[], workStart: number, workEnd: number, timedFrom: number, answerIndex: number): ConversationRenderItem[] {
  const working = entries.slice(workStart, workEnd);
  const activityCount = working.filter((entry) => entry.kind === "activity").length;
  const hasInterimText = working.some((entry) => entry.kind === "message");
  if (!hasInterimText && activityCount < 2) {
    return passthrough(entries, workStart, workEnd);
  }

  const kept: ConversationEntryItem[] = [];
  const folded: ConversationEntryItem[] = [];
  working.forEach((entry, offset) => {
    const index = workStart + offset;
    if (entry.kind === "artifact" || entry.kind === "managed-task") {
      kept.push({ kind: "entry", entry, index });
      return;
    }
    if (entry.kind === "activity" && entry.notices.length > 0) {
      kept.push({ kind: "entry", entry, index, activityPart: "notices" });
    }
    if (entry.kind !== "activity" || entry.toolGroup.length > 0 || entry.thoughts.length > 0) {
      folded.push({ kind: "entry", entry, index, activityPart: entry.kind === "activity" ? "tools" : undefined });
    }
  });
  const answer = entries[answerIndex] as MessageEntry;
  const fold: TurnWorkFold = {
    key: `turn-work:${answer.message.id}`,
    title: getFoldTitle(entries[timedFrom], answer),
    callCount: working.reduce((count, entry) => count + (entry.kind === "activity" ? entry.toolGroup.length : 0), 0),
    items: folded
  };
  return [{ kind: "fold", fold }, ...kept];
}

// Splits a turn at each answer a run delivered, so every answer stays visible and only the work
// between it and the previous answer (or the user's message) folds. The tail after the last delivered
// answer folds up to its last assistant message once the turn is finished.
function buildTurnItems(entries: ConversationDisplayEntry[], start: number, end: number, canFoldTail: boolean): ConversationRenderItem[] {
  if (!isUserEntry(entries[start])) {
    return passthrough(entries, start, end);
  }
  const items: ConversationRenderItem[] = passthrough(entries, start, start + 1);
  let cursor = start + 1;
  let timedFrom = start;
  for (let index = cursor; index < end; index += 1) {
    if (!isDeliveredAnswer(entries[index])) continue;
    const answer = getAnswerRange(entries, index, cursor);
    items.push(...foldWork(entries, cursor, answer.start, timedFrom, index), ...passthrough(entries, answer.start, answer.end));
    cursor = answer.end;
    timedFrom = index;
    index = answer.end - 1;
  }
  const tailAnswer = canFoldTail ? findLastAssistantMessage(entries, cursor, end) : -1;
  if (tailAnswer < 0) {
    return [...items, ...passthrough(entries, cursor, end)];
  }
  const answer = getAnswerRange(entries, tailAnswer, cursor);
  return [...items, ...foldWork(entries, cursor, answer.start, timedFrom, tailAnswer), ...passthrough(entries, answer.start, end)];
}

// Folds the work between a user message and each answer into one row per answer. The trailing work
// of a running task stays open because its answer is not final yet.
export function buildConversationRenderItems(
  entries: ConversationDisplayEntry[],
  options: { foldFinishedTurns: boolean; isTaskRunning: boolean }
): ConversationRenderItem[] {
  if (!options.foldFinishedTurns) {
    return passthrough(entries, 0, entries.length);
  }
  const turnStarts = entries.flatMap((entry, index) => (index === 0 || isUserEntry(entry) ? [index] : []));
  return turnStarts.flatMap((start, turn) => {
    const end = turnStarts[turn + 1] ?? entries.length;
    const isTrailingRunningTurn = options.isTaskRunning && end === entries.length;
    return buildTurnItems(entries, start, end, !isTrailingRunningTurn);
  });
}
