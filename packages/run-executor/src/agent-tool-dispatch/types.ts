import type { ConversationOrganizationState } from "../agent/conversation-organization.js";
import type { PlatformAgentPreset } from "@meowbert/shared";
import type { SubagentRuntime } from "../subagents/types.js";
import type { PlatformModelCompatibilityMode, PlatformModelType, RunHostFolder, TaskExecutionJob, TaskSource } from "@meowbert/shared";
import type { MachineHandle as DockerSandboxHandle } from "@meowbert/shared/docker-sandbox";
import type { FunctionTool, ResponseInputItem } from "openai/resources/responses/responses";
import type { TaskMessageToolOptions } from "../agent/types.js";
import type { McpConnection } from "../agent/mcp-client.js";
import type { LoadableCapability } from "../code-mode/tools-prompt.js";
import type { TaskLiveSyncFileSummary } from "../agent/live-sync-types.js";
import type { WorkspaceImageDetail } from "../workspaces/workspace-model-settings.js";
import type { LoadedWorkflowRunContext } from "../task-workflows/context-types.js";
import type { ContextManagementV2State } from "../context-management-v2/types.js";
import type { ContextWindowUsage } from "../context-management-v2/token-usage.js";
import type { RunDeadline } from "../agent/run-deadline.js";
import type { ContextEditRequest } from "../context-management-v2/context-edits.js";
import type { RunControl } from "../agent/ports/run-control.js";
import type { StageNativeFileInput, StagedNativeFile } from "../agent/ports/model-gateway.js";
import type { ExecutorSettings } from "../agent/ports/executor-settings.js";
import type { RunFeatures } from "../agent/ports/run-features.js";
import type { ProjectMasterTaskAgent } from "../project-master/task-agent.js";
import type { SwarmDispatchContext } from "../agent-swarm/dispatch-context.js";
import type { SwarmLaneResult, SwarmParkReason } from "../agent-swarm/lane-types.js";
import type { HarnessRunState } from "../agent/harness-run-state.js";

export interface ToolDispatchContext {
  control: RunControl;
  settings: ExecutorSettings;
  features: RunFeatures;
  subagentRuntime?: SubagentRuntime;
  subagentFastAgent?: string | null;
  subagentPresets?: PlatformAgentPreset[];
  allowTaskHistoryTools?: boolean;
  memoryEnabled?: boolean;
  isProjectMaster?: boolean;
  projectMasterTaskAgent?: ProjectMasterTaskAgent | null;
  runId: string;
  taskId: string;
  workspaceId: string;
  environmentId: string;
  actorUserId: string | null;
  selectionUserId?: string | null;
  compatibilityModes?: PlatformModelCompatibilityMode[];
  modelType?: PlatformModelType;
  searchWeb?: (query: string) => Promise<string>;
  stageNativeFile?: (input: StageNativeFileInput) => Promise<StagedNativeFile>;
  contextManagementV2?: ContextManagementV2State | null;
  taskDir: string;
  taskScratchDir: string;
  taskRootPath?: string;
  envRoot: string;
  workspaceRoot: string;
  workspaceRootIsStorageUnit?: boolean;
  liveSyncFiles: TaskLiveSyncFileSummary[];
  hostFolders?: RunHostFolder[];
  // The workspace's own files are stored on Google Drive, so its folders can be searched there.
  driveStorageSearch?: boolean;
  sandbox: DockerSandboxHandle;
  shellEnvOverrides: Record<string, string>;
  shellNetworkEnabled: boolean;
  workspaceRunAsRoot?: boolean;
  triggerSource: TaskSource;
  connectorContextId: string | null;
  defaultTimezone: string;
  runMode: TaskExecutionJob["mode"];
  // Idle compaction turns may only use the notes tools; any other call gets an error.
  notesOnly?: boolean;
  // Post text written outside tool calls to the user, as send_message would.
  deliverPlainText?: boolean;
  completionEligibility?: { finalResponse: boolean; wait: boolean; stop: boolean };
  runToolOptions: TaskMessageToolOptions;
  readOnly: boolean;
  shellToolMaxTimeoutMs: number;
  persistentRuntimeEnabled: boolean;
  imageDetail?: WorkspaceImageDetail;
  skillsRootDir: string | null;
  isSkillAdmin: boolean;
  activeMcpConnections: Map<string, McpConnection>;
  activeSkillTools: FunctionTool[];
  // Tools this turn offers only through exec (code mode); unset when code mode is off.
  codeModeTools?: FunctionTool[];
  // Current request's direct and nested function tools; saved prompts never grant access.
  allowedFunctionTools?: string[];
  // Schemas of the direct function tools, used to repair omitted nullable keys and quoted numbers.
  directFunctionTools?: FunctionTool[];
  // Set while a tool runs inside exec, so its display message is never replayed as a model call.
  codeModeParentCallId?: string;
  enableSkillById: (skillId: string) => Promise<{ doc: string | null; toolNames: string[] }>;
  // Skills and tool groups enable_skill can load in this run, which search_tools reports until loaded.
  onDemandSkills?: LoadableCapability[];
  initializeSandbox?: () => Promise<{ alreadyInitialized: boolean }>;
  appendPromptDelta?: (input: { reason: string; content: string; role?: "developer" | "system" }) => void;
  refreshGitHubToken?: () => Promise<{ ok: boolean; login?: string; expiresAt?: string | null; error?: string }>;
  getCurrentLeafMessageId: () => string | null;
  setCurrentLeafMessageId: (messageId: string) => void;
  publishMidRunMessages?: () => Promise<void>;
  cancellationSignal?: AbortSignal;
  assertNotCancelled: () => Promise<void>;
  workflowContext?: LoadedWorkflowRunContext | null;
  // The task's harness settings for this run; handlers update it when the agent changes them.
  harness?: HarnessRunState;
  // Set for every run of an Agent Swarm task (leader and lanes).
  swarm?: SwarmDispatchContext | null;
  workflowActions?: {
    submitLongHorizonResponse?: (message: string) => Promise<{ roundNo: number; reviewerTaskIds: string[] }>;
    submitLongHorizonReview?: (
      review: string,
      approved: boolean
    ) => Promise<{
      roundNo: number;
      approvedCount: number;
      rejectedCount: number;
      totalCount: number;
      majority: number;
      outcome: "pending" | "approved" | "changes_requested";
    }>;
  };
}

export interface BudgetTelemetry {
  tokenBudget?: number | null;
  observedTokenUsage?: number;
  timeBudgetMinutes?: number | null;
  elapsedSeconds?: number;
  remainingSeconds?: number | null;
  isWrapUpRequired?: boolean;
}

export interface ToolDispatchState {
  organization?: ConversationOrganizationState;
  subagentWaitDeadline?: string;
  // A swarm call that ends the run: the caller parks until its lanes finish (only laneIds when set),
  // or a lane submits.
  swarmPark?: { reason: SwarmParkReason; laneIds?: string[] };
  swarmSubmit?: SwarmLaneResult;
  repeatedToolCall?: { name: string; parameters: string; count: number };
  conversationItems: ResponseInputItem[];
  runPersistedItems: ResponseInputItem[];
  contextUsage?: {
    usedTokens: number;
    maxContextTokens: number;
    percent: number;
  } | null;
  // V2 active-window accounting; contextUsage remains the exact previous request's input usage.
  contextWindowUsage?: ContextWindowUsage | null;
  budgetTelemetry?: BudgetTelemetry | null;
  // The run's hard time limit, if it has one; see agent/run-deadline.ts.
  runDeadline?: RunDeadline | null;
  commandStep: number;
  finalResponseSegments?: Array<{ response: string; notify: boolean; partial: boolean; summary?: string }>;
  // send_message text waiting to be posted once this turn's calls are recorded.
  pendingMidRunMessages?: string[];
  // The latest of those already posted: what the user gets when final_response is empty.
  lastPostedMessage?: string;
  pendingContextV2Reset?: boolean;
  // V2 call numbers assigned in this run, by provider call id, and the highest number in use.
  callNumbers?: Map<string, number>;
  lastCallNumber?: number;
  // Context edits requested this turn, applied together at the turn boundary.
  pendingContextEdits?: ContextEditRequest[];
  // Stateful external harnesses (such as agy_acp) cannot prune earlier tool outputs, so omit
  // routine per-call context and call_number boilerplate unless a wrap-up/deadline warning fires.
  omitRoutineToolOutputContext?: boolean;
}

export interface ToolDispatchResult {
  sawToolCall: boolean;
  sawFunctionToolCall: boolean;
  plainTextDelivered?: boolean;
  finalResponse: {
    summary?: string;
    response: string;
    notify: boolean;
    partial: boolean;
  } | null;
  waitRequest: {
    response: string;
    notify: boolean;
    seconds: number | null;
    nextRunAt: string | null;
  } | null;
  stopRequest: {
    response: string;
    notify: boolean;
  } | null;
  workflowPause:
    | {
      kind: "long_horizon_submitted" | "long_horizon_reviewed";
      response?: string;
    }
    | null;
}
