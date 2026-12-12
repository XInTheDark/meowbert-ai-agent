import type {
  ComputerToolName,
  ConversationMap,
  DesktopComputerExecutorResult,
  DesktopComputerStatus,
  HarnessSettings,
  HarnessSettingsChange,
  MemoryRecord,
  MemoryRecordQueryInput,
  MemoryRecordQueryOutput,
  MemoryRecordRetireInput,
  MemoryRecordSetInput,
  MemoryRecordSetOutput
} from "@meowbert/shared";
import type { TaskHistoryMessage, TaskHistorySearchInput, TaskHistorySearchResult, TaskMessageToolOptions } from "../types.js";
import type {
  TaskLiveSyncFolderSearchFilters,
  TaskLiveSyncFolderSearchResult,
  TaskLiveSyncStatus
} from "../live-sync-types.js";
import type { LiveSyncFileVersionContent, LiveSyncFileVersionList } from "@meowbert/shared/live-sync-file-versions";

type JsonRecord = Record<string, unknown>;

// Tools whose state lives on the control plane. The control plane runs them with the run's own
// identity (task, project, workspace, acting user); arguments carry only what the agent chose.
// The executor records the call, its events and its result; these only return the output.
export interface PlatformToolHost {
  hostShell?: (input: { command: string; timeoutMs: number }) => Promise<Record<string, unknown>>;
  queryTasks(filters: TaskHistorySearchInput): Promise<TaskHistorySearchResult>;
  viewTaskHistory(input: { taskId: string; maxMessages: number }): Promise<ViewedTaskHistory | null>;
  readTaskEvidence(input: TaskEvidenceInput): Promise<TaskEvidenceOutput>;
  readOrganizedTaskHistory(input: {
    args: OrganizedHistoryArguments;
    branchLeafId: string | null;
    allowOtherTasks: boolean;
    staged: OrganizationStagedState | null;
  }): Promise<JsonRecord>;
  searchMemory(input: {
    query: string;
    limit: number;
    scope: "all" | "workspace" | "current_project";
    paths: string[] | null;
  }): Promise<MemorySearchOutput>;
  // Memory records in the run's workspace, project and task; writes throw with the reason they were refused.
  setMemoryRecord(input: MemoryRecordSetInput): Promise<MemoryRecordSetOutput>;
  retireMemoryRecord(input: MemoryRecordRetireInput): Promise<MemoryRecord>;
  queryMemoryRecords(input: MemoryRecordQueryInput): Promise<MemoryRecordQueryOutput>;
  // A task changed Memory files, so history saves a step.
  noteMemoryWrite(): Promise<void>;

  createRecurringTask(input: {
    message: string;
    mode: "scheduled" | "infinite";
    repeat: string | null;
    timezone: string | null;
    enabledTools: AgentEnabledTools | null;
    currentToolOptions: TaskMessageToolOptions;
  }): Promise<CreatedRecurringTask>;
  editCurrentTaskSchedule(input: {
    repeat: string | null;
    timezone: string | null;
    enabledTools: AgentEnabledTools | null;
  }): Promise<RecurringScheduleState>;
  pauseRecurringSchedule(): Promise<RecurringScheduleState>;
  applyInfiniteWait(seconds: number): Promise<string>;
  // Applies the agent's harness_settings change; throws with the reason when it is not allowed.
  updateHarnessSettings(change: HarnessSettingsChange): Promise<HarnessSettingsSnapshot>;
  // Times the next keep-alive cycle after this run; null when keep-alive is no longer on.
  // A spent budget ends keep-alive instead.
  scheduleKeepAliveCycle(input: { idle: boolean; budgetExhausted: boolean }): Promise<string | null>;
  // Adds this run's tokens to the task's total, which its token budget is checked against.
  addTaskSpentTokens(tokens: number): Promise<void>;

  createSubtask(input: {
    message: string;
    title: string | null;
    enabledTools: AgentEnabledTools | null;
    fallbackToolOptions: TaskMessageToolOptions;
  }): Promise<CreatedSubtask>;
  startSubtasks(input: { taskIds: string[]; timeoutSeconds: number | null }): Promise<StartedSubtasks>;

  liveSyncStatus(input: { taskRelativePath: string }): Promise<TaskLiveSyncStatus>;
  liveSyncTransfer(input: { action: "pull" | "push"; taskRelativePath: string; force?: boolean }): Promise<TaskLiveSyncStatus>;
  // With scope "storage", taskRelativePath is the full path of a folder in the workspace's own
  // files and subfolder is null. Older executors omit scope and timeoutSeconds.
  liveSyncFolderSearch(input: {
    taskRelativePath: string;
    subfolder: string | null;
    depth: number;
    filters: TaskLiveSyncFolderSearchFilters;
    scope?: import("@meowbert/shared/live-sync-folder-search").LiveSyncFolderSearchScope;
    timeoutSeconds?: number;
  }): Promise<TaskLiveSyncFolderSearchResult>;
  // filePath is the file inside a linked folder, or null when the linked item is the file itself.
  liveSyncFileVersions(input: {
    taskRelativePath: string;
    filePath: string | null;
    limit: number;
    modifiedBefore: string | null;
  }): Promise<LiveSyncFileVersionList>;
  liveSyncFileVersionContent(input: {
    taskRelativePath: string;
    filePath: string | null;
    versionId: string;
  }): Promise<LiveSyncFileVersionContent>;

  createProjectCanvas(input: { name: string; entryPath: string }): Promise<CreatedProjectCanvas>;
  recordProjectCanvasEntry(input: { canvasId: string; entryPath: string }): Promise<void>;
  markArtifacts(input: { artifacts: Array<{ relativePath: string; size: number; sha256?: string }> }): Promise<void>;
  unmarkArtifacts(input: { relativePaths: string[] }): Promise<void>;

  refreshGitHubToken(): Promise<GitHubTokenRefresh>;
  // Proxy credentials a skill's MCP server uses to read a connected source for this run.
  issueSourceAccess(input: {
    sourceId: string;
    provider: string;
    ticketScope: "source_proxy" | "source_reference_proxy";
  }): Promise<Record<string, string>>;

  getDesktopComputerPresence(): Promise<DesktopComputerPresence | null>;
  requestDesktopComputerAction(input: {
    toolName: ComputerToolName;
    args: JsonRecord;
    timeoutMs?: number;
  }): Promise<DesktopComputerExecutorResult>;

  persistentShell(input: PersistentShellRequest): Promise<JsonRecord>;
  readShellSessionWaitState(input: { sessionId: string }): Promise<ShellSessionWaitState>;
}

export type PlatformToolName = keyof PlatformToolHost;

export interface TaskEvidenceInput {
  task_id: string;
  message_id: string | null;
  before_message_id: string | null;
  offset_chars: number | null;
}

export interface TaskEvidenceOutput {
  task_id: string;
  items: Array<{
    message_id: string;
    parent_message_id: string | null;
    role: "user" | "assistant" | "tool";
    created_at: string;
    content: string;
    offset_chars: number;
    next_offset_chars: number | null;
  }>;
  next_before_message_id: string | null;
}

// Tool choices the agent passes on to a task it creates.
export interface AgentEnabledTools {
  web_search?: boolean | null;
  memory_search?: boolean | null;
  schedule_task?: boolean | null;
  subtasks?: boolean | null;
  computer_use?: boolean | null;
  enabled_skills?: string[] | null;
}

export interface DesktopComputerPresence {
  sessionId: string;
  connectedAt: string;
  lastSeenAt: string;
  status: DesktopComputerStatus;
}

export interface MemorySearchOutput {
  sync_status: {
    state: string;
    search_target: string;
    active_generation: string | null;
    detail: string | null;
    error: string | null;
    last_started_at: string | null;
    last_successful_at: string | null;
    updated_at: string | null;
  };
  items: Array<{
    id: string;
    score: number;
    text: string;
    file_path: string;
    relative_path: string;
    line_start: number | null;
    line_end: number | null;
  }>;
}

export interface ViewedTaskHistory {
  task_id: string;
  title: string | null;
  status: string;
  files: string[];
  messages: TaskHistoryMessage[];
}

export interface OrganizedHistoryArguments {
  task_id?: string | null;
  max_messages?: number | null;
  view?: "messages" | "navigation" | null;
  cursor?: string | null;
  branch_leaf_id?: string | null;
  message_ids?: string[] | null;
}

export interface OrganizationStagedState {
  outline: string | null;
  graph: ConversationMap | null;
  outlineChanged: boolean;
  mapChanged: boolean;
}

export interface HarnessSettingsSnapshot {
  settings: HarnessSettings;
  spentTokens: number;
  // The latest keep-alive deadline the agent may set right now.
  latestAgentKeepAliveUntil: string | null;
  maxSandboxKeepWarmMinutes: number;
}

export interface RecurringScheduleState {
  mode: "scheduled" | "infinite";
  state: "active" | "paused" | "cancelled";
  repeat: string | null;
  timezone: string;
  nextRunAt: string | null;
}

export interface CreatedRecurringTask {
  taskId: string;
  runId: string;
  mode: "scheduled" | "infinite";
  scheduleState: "active";
  repeat: string | null;
  timezone: string;
  nextRunAt: string | null;
}

export interface CreatedSubtask {
  taskId: string;
  title: string | null;
  status: string;
  subtaskDepth: number;
  taskRootPath: string;
  createdAt: string;
}

export interface StartedSubtasks {
  ok: boolean;
  timed_out: boolean;
  timeout_seconds: number;
  subtasks: Array<{
    task_id: string;
    title: string | null;
    status: string;
    completed_at: string | null;
    final_response: string | null;
    exit_reason: string | null;
    error_summary: string | null;
    timed_out: boolean;
  }>;
}

export interface CreatedProjectCanvas {
  id: string;
  name: string;
  rootPath: string;
  entryPath: string;
}

export interface GitHubTokenRefresh {
  ok: boolean;
  login?: string;
  expiresAt?: string | null;
  contentsPermission?: string | null;
  repositorySelection?: string | null;
  canReadContents?: boolean;
  canWriteContents?: boolean;
  error?: string;
  // Shell variables to merge into the run's environment when the refresh succeeds.
  env?: Record<string, string>;
}

// Cloud project shells outlive runs in server-owned containers; local shells belong to the run container.
// Each action returns the output the agent sees.
export type PersistentShellRequest =
  | { action: "list" }
  | { action: "status"; sessionId: string; tailLines?: number | null; saveOutputPath?: string | null }
  | { action: "start"; command?: string | null; mode?: "terminal" | "pipe" | null; lifetimeSeconds?: number | null; envOverrides: Record<string, string> }
  | { action: "stop"; sessionId: string }
  | {
      action: "control";
      sessionId: string;
      control: "input" | "interrupt" | "eof" | "resize";
      data?: string | null;
      cols?: number | null;
      rows?: number | null;
    }
  | { action: "run"; sessionId: string; command: string; force: boolean; envOverrides: Record<string, string> };

// What an in-run wait watches on a persistent shell session.
export interface ShellSessionWaitState {
  sessionId: string;
  status: string;
  commandId: string | null;
  exitCode: number | null;
  output: string;
  outputTruncated: boolean;
  outputVersion: string | null;
  stopReason: string | null;
}
