import type { TokenUsageTotals } from "./token-usage-stats.js";

// API shapes of the admin settings pages: storage, archives, processes, migrations, statistics,
// newsletters and plan usage limits.

export interface AdminWorkspaceStorageMigrationSummary {
  id: string;
  sourceBackendId: string;
  targetBackendId: string;
  status: "queued" | "running" | "failed" | "completed" | "cancelled";
  errorSummary: string | null;
  requestSource: "manual" | "default_change_bulk";
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AdminActiveWorkspaceStorageMigrationSummary {
  id: string;
  workspaceId: string;
  workspaceName: string;
  ownerEmail: string | null;
  sourceBackendId: string;
  sourceBackendLabel: string;
  targetBackendId: string;
  targetBackendLabel: string;
  status: "queued" | "running";
  requestSource: "manual" | "default_change_bulk";
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
}

export interface AdminStorageMigrationActivitySummary {
  queuedCount: number;
  runningCount: number;
  hiddenActiveCount: number;
  activeMigrations: AdminActiveWorkspaceStorageMigrationSummary[];
}

export interface AdminWorkspaceStorageSummary {
  id: string;
  name: string;
  ownerEmail: string | null;
  storageBackendId: string;
  storageBackendLabel: string;
  rootPath: string;
  latestMigration: AdminWorkspaceStorageMigrationSummary | null;
}

export interface AdminStorageUserSummary {
  id: string;
  email: string;
  displayName: string | null;
  ownedWorkspaceCount: number;
}

export interface AdminStorageBackendSummary {
  id: string;
  type: "local" | "mounted";
  label: string;
  workspaceCount: number;
  mounted: boolean;
  healthState: "ready" | "error";
  healthMessage: string | null;
}

export interface AdminTaskHistoryArchiveSummary {
  enabled: boolean;
  mountPath: string | null;
  rootPath: string | null;
  mounted: boolean;
  healthState: "ready" | "error" | "disabled";
  healthMessage: string | null;
  warmRetentionDays: number;
  taskCount: number;
}

export interface AdminStorageOverview {
  defaultWorkspaceBackendId: string;
  configuredDefaultWorkspaceBackendId: string;
  backends: AdminStorageBackendSummary[];
  migrationActivity: AdminStorageMigrationActivitySummary;
  taskHistoryArchive: AdminTaskHistoryArchiveSummary;
  workspaces: AdminWorkspaceStorageSummary[];
}

export interface AdminTaskHistoryArchiveRun {
  id: string;
  taskId: string | null;
  taskTitle: string | null;
  triggerSource: "scheduled" | "manual";
  status: "queued" | "running" | "completed" | "skipped" | "failed";
  archiveKey: string | null;
  originalSizeBytes: number | null;
  compressedSizeBytes: number | null;
  messageCount: number | null;
  eventCount: number | null;
  revisionCount: number | null;
  workflowMessageCount: number | null;
  errorSummary: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export interface AdminPostgresRelationStorage {
  name: string;
  tableBytes: number;
  indexBytes: number;
  totalBytes: number;
  estimatedLiveRows: number;
  estimatedDeadRows: number;
  lastVacuumAt: string | null;
  lastAutovacuumAt: string | null;
}

export interface AdminHostStorageOverview {
  postgres: {
    databaseName: string;
    databaseBytes: number;
    relations: AdminPostgresRelationStorage[];
  };
  eventRetention: {
    debugMode: boolean;
    pruningEnabled: boolean;
    retainedEventsPerTask: number;
    insertPruneBatchSize: number;
    backlogIntervalSeconds: number;
    backlogDeleteBatchSize: number;
    safetyIntervalHours: number;
  };
  taskHistoryArchive: {
    enabled: boolean;
    mountPath: string | null;
    rootPath: string | null;
    mounted: boolean;
    healthState: "ready" | "error" | "disabled";
    healthMessage: string | null;
    warmRetentionDays: number;
    warmTaskCount: number;
    archivingTaskCount: number;
    archivedTaskCount: number;
    failedTaskCount: number;
    eligibleTaskCount: number;
    recentRuns: AdminTaskHistoryArchiveRun[];
  };
}

export interface AdminTaskProcessSummary {
  taskId: string;
  taskTitle: string | null;
  taskStatus: "queued" | "starting" | "running";
  taskSource: string;
  workflowType: string | null;
  createdAt: string;
  updatedAt: string;
  workspaceId: string;
  workspaceName: string;
  projectId: string;
  projectName: string;
  initiatorUserId: string | null;
  initiatorEmail: string | null;
  initiatorDisplayName: string | null;
  runId: string | null;
  runAttemptNo: number | null;
  runKind: string | null;
  runStartedAt: string | null;
  workerId: string | null;
  dispatchQueueState: string | null;
  dispatchClass: string | null;
  dispatchQueuedAt: string | null;
  dispatchStartedAt: string | null;
}

export interface AdminProcessOverview {
  totalCount: number;
  queuedCount: number;
  startingCount: number;
  runningCount: number;
  processes: AdminTaskProcessSummary[];
}

export interface AdminRuntimeMigrationRunSummary {
  id: string;
  status: "queued" | "running" | "failed" | "completed" | "cancelled";
  errorSummary: string | null;
  summary: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export type AdminStatisticsRange = "24h" | "7d" | "30d" | "90d" | "custom";

export type AdminStatisticsBucket = "hour" | "day" | "week" | "month";

export interface AdminUsageStatisticsFilterOption {
  id: string;
  label: string;
  detail: string | null;
  requestCount: number;
  totalTokens: number;
}

export interface AdminUsageStatisticsPoint extends TokenUsageTotals {
  bucketStart: string;
}

export interface AdminUsageStatisticsBreakdown extends TokenUsageTotals {
  id: string;
  label: string;
  detail: string | null;
}

export interface AdminUsageStatisticsSummary extends TokenUsageTotals {
  activeUserCount: number;
  modelCount: number;
  averageTokensPerRequest: number;
}

export interface NewsletterCampaignSummary {
  id: string;
  subject: string;
  bodyText: string;
  status: "queued" | "sending" | "completed" | "failed";
  createdByUserId: string | null;
  createdAt: string;
  totalRecipients: number;
  queuedCount: number;
  sentCount: number;
  failedCount: number;
}

export interface SubscriptionUsageLimit {
  weightedTokens: number;
  durationDays: number;
}
