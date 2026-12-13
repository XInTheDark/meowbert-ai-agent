import type { ConversationNavigation, ConversationSnapshot, TaskEventType, TaskProgress, TaskStatus } from "@meowbert/shared";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { RunBootstrap, RunRuntimeRoute } from "./run-bootstrap.js";
import type { PlatformToolHost } from "./platform-tools.js";
import type { WindowRequestState, WindowRequestUpdate } from "../window-request-types.js";

// Everything a run does with the control plane's database and pub/sub. Cloud workers use an
// in-process implementation; executors elsewhere reach the same operations through the Run API.
// Every argument and result is plain JSON so each call can cross a process boundary.
export interface RunControl {
  bootstrap(): Promise<RunBootstrap>;
  activateFallbackModel?(currentModel: string): Promise<RunRuntimeRoute | null>;
  setTaskStatus(status: TaskStatus): Promise<boolean>;
  readCancellation(): Promise<RunCancellationState>;
  watchCancellation(notify: (reason: RunCancellationReason) => void): () => void;
  consumeCommandInterrupt(step: number): Promise<boolean>;
  appendMessage(input: AppendRunMessageInput): Promise<string>;
  // Moves the run's selecting user to this message; a no-op for runs without one.
  selectBranch(messageId: string): Promise<void>;
  emitEvent(type: TaskEventType, payload: Record<string, unknown>): Promise<void>;
  isDebugEnabled(): Promise<boolean>;
  loadConversationNavigation(leafMessageId: string | null): Promise<ConversationNavigation>;
  setGeneratedTitle(title: string): Promise<void>;
  // The task's current update_progress plan, kept across runs.
  loadTaskProgress(): Promise<TaskProgress | null>;
  saveTaskProgress(progress: TaskProgress | null): Promise<void>;
  recordToolCallStart(input: RunToolCallStart): Promise<void>;
  recordToolCallResult(input: RunToolCallResult): Promise<void>;
  // Clears calls an earlier run left unfinished once the agent has been told about them.
  resolveInterruptedToolCalls(callIds: string[]): Promise<void>;
  readonly context: RunContextStore;
  readonly platform: PlatformToolHost;
  complete(input: RunCompletion): Promise<RunCompletionResult>;
  fail(input: RunFailure): Promise<void>;
}

export type RunMessageRole = "user" | "assistant" | "system" | "tool";

export interface AppendRunMessageInput {
  role: RunMessageRole;
  content: Record<string, unknown>;
  parentMessageId: string | null;
  agentId?: string | null;
  reasoningContentCount?: number | null;
  organizationSnapshots?: Array<Pick<ConversationSnapshot, "kind" | "payload_json">>;
}

export type RunCancellationReason = "explicit_cancel" | "interrupt_and_resume" | "newer_attempt";

export interface RunCancellationState {
  cancelRequested: boolean;
  resumeAfterInterrupt?: boolean;
  latestAttempt: boolean;
}

export interface RunToolCallStart {
  callId: string;
  name: string;
  arguments: string;
}

export interface RunToolCallResult {
  callId: string;
  output: string;
}

// How a run ends when the agent loop finishes normally.
export type RunCompletion =
  | {
      // The task finished its turn: completion, delivery and recurring-schedule bookkeeping.
      kind: "succeeded";
      finalResponse: string;
      notificationRequested: boolean;
      pauseTimedSchedule: boolean;
    }
  | {
      // The run ended and leaves the task in this status (paused workflows, compaction runs).
      kind: "status";
      status: TaskStatus;
      // Left unset to keep what the run already recorded.
      notificationRequested?: boolean;
    }
  | {
      // Another path already moved the task on; only the run itself ends.
      kind: "ended";
    };

export interface RunCompletionResult {
  updatedStatus: boolean;
}

export interface RunFailure {
  errorMessage: string;
  // The provider's Retry-After, when the failure came with one.
  retryAfterMs?: number;
  // Model output produced before the failure, kept on the branch.
  persistedItems: ResponseInputItem[];
  currentLeafMessageId: string | null;
  agentId: string | null;
  reasoningContentCount: number;
}

export interface ContextWindowRef {
  taskId: string;
  windowId: string;
  contextNodeId: string;
}

export interface OpenedContextWindow {
  firstWindowId: string;
  windowId: string;
  contextNodeId: string;
  previousWindowId: string | null;
  ordinal: number;
}

export interface ContextHistoryWindow {
  windowId: string;
  ordinal: number;
  // Null for an empty window. Older control planes leave it out.
  lastItemId?: string | null;
  // Inclusive branch boundary; null or absent means the current, unbounded window.
  maxOrdinal?: number | null;
}

export interface StoredContextHistoryItem {
  id: string;
  callNumber: number | null;
  item: ResponseInputItem;
}

export interface HistorySearchInput {
  query: string;
  limit: number | null;
  window_id: string | null;
  role: string | null;
  tool: string | null;
}

export interface HistorySearchResult {
  error?: string;
  // Set while earlier history is still being indexed and results may be incomplete.
  notice?: string;
  items: Array<{
    item_id: string;
    window_id: string;
    call_number: number | null;
    role: string;
    tool: string | null;
    score: number;
    excerpt: string;
  }>;
}

export interface ContextHistoryRecord {
  id: string;
  item: ResponseInputItem;
  callNumber?: number;
}

export interface ContextNotesSummary {
  continuity: string | null;
  index: Array<{ path: string; size: number; updatedAt: string }>;
}

// Persistence for v2 context windows, their history items and private notes.
export interface RunContextStore {
  // Records the task's context session on its first run and moves a task that started on the
  // retired v1 to v2. The version argument stays for desktop builds that still send it.
  freezeVersion(requestedVersion: "v2", runtimeModel: string): Promise<"v2">;
  openWindow(branchLeafMessageId: string | null): Promise<OpenedContextWindow>;
  loadWindowItems(windowId: string): Promise<ResponseInputItem[]>;
  recordItems(window: ContextWindowRef, records: ContextHistoryRecord[]): Promise<void>;
  // The highest call number recorded for the task, or 0.
  loadLastCallNumber(): Promise<number>;
  loadNotesSummary(contextNodeId: string): Promise<ContextNotesSummary>;
  // Preserve the first window-opening prompt across runs, even after private notes change.
  freezeWindowPrompt(window: ContextWindowRef, items: ResponseInputItem[]): Promise<ResponseInputItem[]>;
  // Freezes the setup once; later requests change only what `update` allows.
  prepareWindowRequest(window: ContextWindowRef, request: WindowRequestState, update: WindowRequestUpdate): Promise<WindowRequestState>;
  startNewWindow(window: ContextWindowRef, branchLeafMessageId: string | null, reason: string): Promise<{ windowId: string; contextNodeId: string; ordinal: number }>;
  linkVisibleMessage(window: ContextWindowRef, visibleMessageId: string): Promise<string>;
  // The windows on this window's lineage, oldest first.
  listHistoryWindows(window: ContextWindowRef): Promise<ContextHistoryWindow[]>;
  // Every item of one of the task's windows, in order.
  loadHistoryWindow(window: ContextWindowRef, windowId: string): Promise<StoredContextHistoryItem[]>;
  // Semantic and keyword search over the lineage's windows, when the admin has it switched on.
  searchHistory(window: ContextWindowRef, input: HistorySearchInput): Promise<HistorySearchResult>;
  writeNote(window: ContextWindowRef, input: { path: string; text: string; append: boolean }): Promise<{ path: string; bytes: number }>;
  listNotes(window: ContextWindowRef, input: {
    prefix?: string | null;
    contains?: string | null;
    max_results?: number | null;
    file_order_by?: "name" | "created_at" | "updated_at" | null;
    file_order?: "ascending" | "descending" | null;
  }): Promise<{ files: Array<{ path: string; bytes: number; created_at: string; updated_at: string }> }>;
  readNote(window: ContextWindowRef, input: { path: string; start_line?: number | null; stop_line?: number | null }): Promise<Record<string, unknown>>;
}
