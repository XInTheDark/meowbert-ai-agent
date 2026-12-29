import type { PlatformModelCompatibilityMode, PlatformModelType, RunHostFolder } from "@meowbert/shared";
import type { TaskSnapshot } from "../types.js";
import type { TaskLiveSyncFileSummary } from "../live-sync-types.js";
import type { RunToolCallStart } from "./run-control.js";
import type { ProjectMasterTaskAgent } from "../../project-master/task-agent.js";
import type { GoogleWorkspaceRuntimeReference } from "../google-workspace-references.js";

// What the control plane resolves before a run starts. A remote executor receives it when it
// claims the run, with every credential removed from the snapshot.
export interface RunBootstrap {
  fileHost?: import("@meowbert/shared").WorkspaceFileHost;
  snapshot: TaskSnapshot;
  runActorUserId: string | null;
  runActorIsSuperAdmin: boolean;
  runStartedAt: string;
  roots: RunRoots;
  liveSyncFiles: TaskLiveSyncFileSummary[];
  // Host folders attached to the project's Context or this task. Older control planes omit it.
  hostFolders?: RunHostFolder[];
  // The workspace's own files are stored on Google Drive and can be searched there. Older
  // control planes omit it.
  driveStorageSearch?: boolean;
  runtime: RunRuntimeRoute;
  memoryEnabled: boolean;
  // Pinned Memory records this run can see. Older control planes omit it.
  memoryRecords?: RunMemoryRecords | null;
  // Topic files in .memory for this workspace and project, read from Memory history. Older control planes omit it.
  memoryDirectory?: RunMemoryDirectory | null;
  // Admin switches for Memory search and session history search; older control planes omit them.
  embeddingFeatures?: import("@meowbert/shared").EmbeddingFeatures;
  thoughtPersistenceEnabled: boolean;
  github: RunGitHubAccess;
  // The workspace's packvcs setup, when it has one and this run can use it.
  packvcs?: import("@meowbert/shared").PackvcsRunSettings | null;
  sandboxResources: RunSandboxResources;
  googleWorkspaceReferences: GoogleWorkspaceRuntimeReference[];
  hasGoogleWorkspaceFolders: boolean;
  scheduleInfo: RunScheduleInfo | null;
  harness?: RunHarnessState | null;
  isProjectMaster: boolean;
  projectMasterTaskAgent: ProjectMasterTaskAgent | null;
  // Tool calls a previous attempt started but never recorded a result for.
  unfinishedToolCalls: RunToolCallStart[];
  // Always empty. Desktop builds up to 2026.11.5 refuse to run without this field and skip their
  // input check when it is empty.
  inputs?: [];
  sandboxImage?: {
    reference: string;
    digest: string | null;
  };
}

export interface RunMemoryRecords {
  pinned: import("@meowbert/shared").MemoryRecord[];
}

export interface MemoryDirectoryEntry {
  // Path relative to .memory (workspace) or .memory/projects/<projectId> (project).
  path: string;
  summary: string | null;
}

export interface RunMemoryDirectory {
  workspace: MemoryDirectoryEntry[];
  project: MemoryDirectoryEntry[];
  omittedWorkspace?: number;
  omittedProject?: number;
}

// Absolute workspace and project roots as the executor sees them.
export interface RunRoots {
  workspaceRoot: string;
  envRoot: string;
  // When a remote executor is given a user-mounted backend, these relative paths are used
  // instead of the server's absolute paths. Cloud executors continue to use the absolute roots.
  workspaceRootRelative?: string;
  envRootRelative?: string;
  storageBackendId?: string;
}

// The model route the run was admitted with. Provider credentials stay behind the model gateway.
export interface RunRuntimeRoute {
  providerKind: "platform" | "byo" | "chatgpt";
  providerBaseUrl: string;
  chatGptCodex: boolean;
  supportsNativeCompaction: boolean;
  agentId: string | null;
  isQualityReviewSpecialist: boolean;
  model: string;
  compatibilityModes: PlatformModelCompatibilityMode[];
  modelType: PlatformModelType;
  // Every run uses context management v2. Desktop builds from before v1 was retired still read this.
  requestedContextManagementVersion: "v2";
  baseEnvironmentJsonPayload: Record<string, unknown>;
  environmentPayload: Record<string, unknown>;
  modelPayload: Record<string, unknown>;
  quickModel: string;
  quickModelPayload?: Record<string, unknown>;
  quickModelCompatibilityModes: PlatformModelCompatibilityMode[];
  maxContextTokens: number;
  quickMode: boolean;
  networkRequestLoggingEnabled: boolean;
}

export interface RunGitHubAccess {
  hasConnection: boolean;
  hasAppConnection: boolean;
  installationAccess: {
    contentsPermission: string | null;
    repositorySelection: string | null;
    canReadContents: boolean;
    canWriteContents: boolean;
  } | null;
  // Shell variables for the connection, minted by the control plane.
  env: Record<string, string>;
}

export interface RunSandboxResources {
  pids?: number;
  memoryMb?: number;
  cpus?: number;
}

export interface RunScheduleInfo {
  mode: "scheduled" | "infinite";
  scheduleState: "active" | "paused" | "cancelled";
  repeat: string | null;
  timezone: string;
  nextRunAt: string | null;
  pendingRun: boolean;
  runTimeoutSeconds: number | null;
  runDeadlineAt: string | null;
  // Keep-alive cycle state; older control planes omit it.
  idleCycleCount?: number;
  failedCycleCount?: number;
  lastWakeReason?: "interval" | "failure" | null;
}

// The task's harness settings and the limits that apply to them; older control planes omit it.
export interface RunHarnessState {
  settings: import("@meowbert/shared").HarnessSettings;
  spentTokens: number;
  maxStopCheckAttempts: number;
  // Whether this run may change them with harness_settings.
  agentMayChange: boolean;
}
