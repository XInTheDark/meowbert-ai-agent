import type { AdminSettings } from "../../../lib/types";
import type { AdminSourceProviderSettings } from "../../../sources/sourceTypes";
import type {
  AdminActiveWorkspaceStorageMigrationSummary,
  AdminHostStorageOverview,
  AdminPostgresRelationStorage,
  AdminProcessOverview,
  AdminRuntimeMigrationRunSummary,
  AdminStatisticsBucket,
  AdminStatisticsRange,
  AdminStorageBackendSummary,
  AdminStorageMigrationActivitySummary,
  AdminStorageOverview,
  AdminStorageUserSummary,
  AdminTaskHistoryArchiveRun,
  AdminTaskHistoryArchiveSummary,
  AdminTaskProcessSummary,
  AdminUsageStatisticsBreakdown,
  AdminUsageStatisticsFilterOption,
  AdminUsageStatisticsPoint,
  AdminUsageStatisticsSummary,
  AdminWorkspaceStorageMigrationSummary,
  AdminWorkspaceStorageSummary,
  NewsletterCampaignSummary,
  SubscriptionUsageLimit
} from "@meowbert/shared";

export type {
  AdminActiveWorkspaceStorageMigrationSummary,
  AdminHostStorageOverview,
  AdminPostgresRelationStorage,
  AdminProcessOverview,
  AdminRuntimeMigrationRunSummary,
  AdminStatisticsBucket,
  AdminStatisticsRange,
  AdminStorageBackendSummary,
  AdminStorageMigrationActivitySummary,
  AdminStorageOverview,
  AdminStorageUserSummary,
  AdminTaskHistoryArchiveRun,
  AdminTaskHistoryArchiveSummary,
  AdminTaskProcessSummary,
  AdminUsageStatisticsBreakdown,
  AdminUsageStatisticsFilterOption,
  AdminUsageStatisticsPoint,
  AdminUsageStatisticsSummary,
  AdminWorkspaceStorageMigrationSummary,
  AdminWorkspaceStorageSummary,
  NewsletterCampaignSummary,
  SubscriptionUsageLimit
};


export interface AdminSettingsResponse {
  settings: AdminSettings;
}

export interface AdminStorageResponse {
  storage: AdminStorageOverview;
}

export interface AdminHostStorageResponse {
  hostStorage: AdminHostStorageOverview;
}

export interface AdminTaskEventPruneResponse {
  debugMode: boolean;
  deletedCount: number;
}

export interface AdminTaskEventsVacuumFullResponse {
  result: {
    startedAt: string;
    completedAt: string;
    beforeBytes: number;
    afterBytes: number;
    reclaimedBytes: number;
  };
}

export interface AdminTaskHistoryArchiveRunResponse {
  run: AdminTaskHistoryArchiveRun;
}

export interface AdminProcessesResponse {
  processes: AdminProcessOverview;
}

export interface AdminUsageStatistics {
  range: {
    from: string;
    to: string;
    bucket: AdminStatisticsBucket;
  };
  summary: AdminUsageStatisticsSummary;
  timeSeries: AdminUsageStatisticsPoint[];
  modelBreakdown: AdminUsageStatisticsBreakdown[];
  userBreakdown: AdminUsageStatisticsBreakdown[];
  filterOptions: {
    models: AdminUsageStatisticsFilterOption[];
    users: AdminUsageStatisticsFilterOption[];
  };
}

export interface AdminUsageStatisticsResponse {
  usage: AdminUsageStatistics;
}

export interface AdminTaskHistoryArchiveUpdateResponse {
  warmRetentionDays: number;
}

export interface AdminStorageBackendTestResponse {
  backend: AdminStorageBackendSummary;
}

export interface AdminStorageUserSearchResponse {
  users: AdminStorageUserSummary[];
}

export interface AdminRuntimeMigrationSummary {
  key: "nest_environment_roots" | "provision_local_xfs_project_quotas";
  title: string;
  description: string;
  status: "ready" | "up_to_date" | "action_required" | "queued" | "running" | "failed";
  blockedReason: string | null;
  pendingItems: number;
  detail: string;
  latestRun: AdminRuntimeMigrationRunSummary | null;
}

export interface AdminRuntimeMigrationsResponse {
  migrations: AdminRuntimeMigrationSummary[];
}

export interface AdminRuntimeMigrationRunResponse {
  migration: AdminRuntimeMigrationRunSummary;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  monthlyTokenQuota: number;
  usageLimits: SubscriptionUsageLimit[];
  notes: string | null;
  isActive: boolean;
  isDefault?: boolean;
  workspaceLimit: number | null;
  sandboxPidsLimit: number | null;
  sandboxMemoryMb: number | null;
  sandboxCpus: number | null;
  workspaceStorageMb: number | null;
  persistentRuntimeComputeCredits: number | null;
  persistentRuntimeLimit: number | null;
  agentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionPlanInput {
  name: string;
  usageLimits: SubscriptionUsageLimit[];
  notes: string | null;
  workspaceLimit: number | null;
  sandboxPidsLimit: number | null;
  sandboxMemoryMb: number | null;
  sandboxCpus: number | null;
  workspaceStorageMb: number | null;
  persistentRuntimeComputeCredits: number | null;
  persistentRuntimeLimit: number | null;
  agentIds: string[];
}

export interface SubscriptionPlansResponse {
  plans: SubscriptionPlan[];
}

export interface NewsletterCampaignsResponse {
  campaigns: NewsletterCampaignSummary[];
}

export interface SharedConnectorAdminState {
  connectorType: "telegram" | "discord";
  enabled: boolean;
  hasToken: boolean;
  botUserId: string | null;
  telegramIngestMode: "webhook" | "polling";
}

export interface ListmonkConnectorAdminState {
  provider: "listmonk";
  enabled: boolean;
  baseUrl: string | null;
  apiUsername: string | null;
  hasApiToken: boolean;
  updatedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EmailInboundConnectorAdminState {
  provider: "brevo";
  enabled: boolean;
  inboundDomain: string | null;
  addressMode: "random" | "workspace_custom";
  hasWebhookSecret: boolean;
  hasBrevoApiKey: boolean;
  debugLoggingEnabled: boolean;
  updatedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  webhookUrl?: string | null;
}

export interface EmailInboundDebugEvent {
  id: string;
  provider: "brevo";
  workspaceId: string | null;
  bindingId: string | null;
  eventType: string;
  level: "info" | "warn" | "error";
  message: string;
  details: unknown;
  createdAt: string;
}

export interface EmailInboundDebugEventsResponse {
  events: EmailInboundDebugEvent[];
}

export interface AdminSourcesResponse {
  sources: AdminSourceProviderSettings[];
}

export interface SharedConnectorStatusResponse {
  connectors: {
    telegram: SharedConnectorAdminState;
    discord: SharedConnectorAdminState;
    listmonk: ListmonkConnectorAdminState;
    emailInbound: EmailInboundConnectorAdminState;
  };
}

export interface UpdateListmonkConnectorResponse {
  connector: ListmonkConnectorAdminState;
  warning?: string;
}

export interface UpdateEmailInboundConnectorResponse {
  connector: EmailInboundConnectorAdminState;
}

export interface SyncBrevoInboundWebhookResponse {
  action: "created" | "updated" | "existing";
  webhook: {
    id: number;
    type: string;
    url: string;
    domain: string | null;
    events: string[];
    description: string | null;
  };
}

export interface AnnouncementSummary {
  id: string;
  title: string;
  body: string;
  notify: boolean;
  created_at: string;
}

export type AdminSettingsTabKey =
  | "settings"
  | "statistics"
  | "processes"
  | "utilities"
  | "debug-tool"
  | "storage"
  | "host-storage"
  | "migrations"
  | "model"
  | "ai-providers"
  | "antigravity"
  | "embeddings"
  | "connectors"
  | "sources"
  | "users"
  | "subscriptions"
  | "newsletter"
  | "announcements";

export function formatDebugDetails(details: unknown): string {
  try {
    return JSON.stringify(details ?? {}, null, 2);
  } catch {
    return String(details);
  }
}
