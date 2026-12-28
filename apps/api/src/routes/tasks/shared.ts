import { z } from "zod";
import {
  AGENT_SWARM_MAX_TIME_BUDGET_MINUTES,
  AGENT_SWARM_MAX_TOKEN_BUDGET,
  AGENT_SWARM_SPAWN_EFFORT_MAX,
  AGENT_SWARM_SPAWN_EFFORT_MIN,
  isAbsoluteHostFolderPath,
  isSkillEnabledByConfig,
  MAX_STOP_CHECK_TIMEOUT_SECONDS,
  MAX_WAKE_INTERVAL_SECONDS,
  MIN_STOP_CHECK_TIMEOUT_SECONDS,
  MIN_WAKE_INTERVAL_SECONDS,
  taskExecutionTargetSchema,
  type TaskSource
} from "@meowbert/shared";
import { config } from "../../lib/config.js";
import { query, withTransaction } from "../../lib/db.js";
import { getPromptEntitlementStatus } from "../../services/billing/entitlements.js";
import {
  recordRecurringRunPromptUsageIfRequired,
  resolveRecurringRunPromptEntitlement
} from "../../services/tasks/recurring-run-entitlement.js";
import { enqueueRun } from "../../services/tasks/task-service/index.js";

export const environmentParams = z.object({ envId: z.string().uuid() });
export const taskParams = z.object({ taskId: z.string().uuid() });
export const taskMessageParams = z.object({ taskId: z.string().uuid(), messageId: z.string().uuid() });
export const publicTaskShareParams = z.object({ shareId: z.string().uuid() });

export const taskDetailQuery = z.object({
  messageDetail: z.enum(["full", "metadata", "none"]).default("full")
});

export const taskConversationQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  beforeIndex: z.coerce.number().int().min(0).optional(),
  afterIndex: z.coerce.number().int().min(0).optional(),
  activeLeafMessageId: z.string().uuid().optional(),
  targetMessageId: z.string().uuid().optional()
}).refine((value) => !(value.beforeIndex !== undefined && value.afterIndex !== undefined), {
  message: "beforeIndex and afterIndex are mutually exclusive"
});

export const taskConversationSearchQuery = z.object({
  q: z.string().min(1).max(500),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  activeLeafMessageId: z.string().uuid().optional()
});

export const taskMessageContentBody = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200)
});

export const taskEventsPageQuery = z.object({
  direction: z.enum(["older", "newer"]).default("older"),
  limit: z.coerce.number().int().min(1).max(300).default(120),
  cursorCreatedAt: z.string().datetime().optional(),
  cursorId: z.string().uuid().optional()
});

export const taskEventsStreamQuery = z.object({
  replayLimit: z.coerce.number().int().min(0).max(2_000).default(200)
});

export interface RecurringToolOptions {
  webSearch?: boolean;
  memorySearch?: boolean;
  scheduleTask?: boolean;
  subtasks?: boolean;
  computerUse?: boolean;
  interactiveCanvas?: boolean;
  enabledSkills?: string[];
  enabledSources?: string[];
}

export const taskToolOptionsSchema = z
  .object({
    webSearch: z.boolean().optional(),
    memorySearch: z.boolean().optional(),
    scheduleTask: z.boolean().optional(),
    subtasks: z.boolean().optional(),
    computerUse: z.boolean().optional(),
    interactiveCanvas: z.boolean().optional(),
    enabledSkills: z.array(z.string()).optional(),
    enabledSources: z.array(z.string()).optional()
  })
  .strict()
  .optional();

export const taskAgentSelectionSchema = z
  .object({
    id: z.string().min(1).max(240)
  })
  .strict()
  .optional();

function isRelativeAttachmentPath(value: string): boolean {
  const normalized = value.replace(/\\/g, "/");
  return !normalized.startsWith("/") && !/^[a-zA-Z]:/.test(normalized) && !normalized.split("/").includes("..");
}

export const taskAttachmentSchema = z
  .object({
    id: z.string().min(1).max(240).optional(),
    kind: z.enum(["note", "file", "directory", "canvas", "host_folder"]),
    label: z.string().min(1).max(500),
    content: z.string().min(1),
    relativePath: z.string().min(1).optional(),
    sizeBytes: z.number().finite().nullable().optional(),
    forceInclude: z.boolean().optional(),
    deviceId: z.string().uuid().optional(),
    grantId: z.string().uuid().optional()
  })
  .strict()
  .refine((attachment) => {
    if (attachment.kind === "host_folder") {
      return Boolean(attachment.deviceId && attachment.grantId && isAbsoluteHostFolderPath(attachment.content) && attachment.relativePath === undefined);
    }
    const paths = [attachment.relativePath, attachment.kind === "file" || attachment.kind === "directory" ? attachment.content : undefined];
    return paths.every((value) => value === undefined || isRelativeAttachmentPath(value));
  }, { message: "Attachment paths must stay inside the task or project, or provide a valid host folder grant." });

export const taskAttachmentsSchema = z.array(taskAttachmentSchema).max(50).optional();

export const taskTrashBody = z.object({ trashed: z.boolean().default(true) });
export const taskForkBody = z.object({
  title: z.string().min(1).max(240).optional(),
  messageId: z.string().uuid().optional(),
  copyTaskFiles: z.boolean().optional()
});
export const publicTaskForkBody = taskForkBody.extend({
  environmentId: z.string().uuid()
});
export const taskBranchSelectionBody = z.object({ activeLeafMessageId: z.string().uuid() });
export const taskCommandInterruptBody = z.object({ step: z.number().int().min(0) });
export const taskThreadsQuery = z.object({
  parentMessageId: z.string().uuid()
});
export const createTaskThreadBody = z.object({
  taskId: z.string().uuid().optional(),
  messageId: z.string().uuid(),
  message: z.string().min(1),
  interactiveCanvasId: z.string().uuid().nullable().optional(),
  interactiveCanvasIntent: z.enum(["create", "update", "view"]).optional(),
  attachments: taskAttachmentsSchema,
  selectedText: z.string().min(1).optional(),
  selectedTextLocation: z.string().min(1).optional(),
  tools: taskToolOptionsSchema,
  agent: taskAgentSelectionSchema,
  includeFullHistory: z.boolean().optional(),
  readOnly: z.boolean().optional(),
  executionTarget: taskExecutionTargetSchema.optional()
});

export const taskScheduleCreateSchema = z
  .object({
    type: z.enum(["scheduled", "infinite", "timed"]),
    repeat: z.string().min(1).max(120).nullable().optional(),
    timezone: z.string().min(1).max(120).nullable().optional(),
    timeLimitSeconds: z.number().int().min(60).max(7 * 24 * 60 * 60).nullable().optional()
  })
  .strict()
  .optional();

export const taskSchedulePatchSchema = z
  .object({
    type: z.enum(["standard", "scheduled", "infinite", "timed"]),
    repeat: z.string().min(1).max(120).nullable().optional(),
    timezone: z.string().min(1).max(120).nullable().optional(),
    timeLimitSeconds: z.number().int().min(60).max(7 * 24 * 60 * 60).nullable().optional()
  })
  .strict()
  .optional();

// Harness settings the user sets with a task's parameters. A missing key leaves a setting as it
// is; null clears it. Ranges are checked again when the change is applied.
export const taskHarnessSchema = z
  .object({
    wakeIntervalSeconds: z.number().int().min(MIN_WAKE_INTERVAL_SECONDS).max(MAX_WAKE_INTERVAL_SECONDS).nullable().optional(),
    stopCheckCommand: z.string().trim().min(1).max(4000).nullable().optional(),
    stopCheckTimeoutSeconds: z.number().int().min(MIN_STOP_CHECK_TIMEOUT_SECONDS).max(MAX_STOP_CHECK_TIMEOUT_SECONDS).nullable().optional(),
    tokenBudget: z.number().int().positive().nullable().optional(),
    notify: z.enum(["on_finish", "on_failure", "never"]).nullable().optional(),
    sandboxKeepWarmMinutes: z.number().int().positive().nullable().optional()
  })
  .strict()
  .optional();

export const taskParametersSchema = z
  .object({
    maxSteps: z.number().int().positive().nullable().optional(),
    timeLimitSeconds: z.number().int().min(60).max(7 * 24 * 60 * 60).nullable().optional(),
    allowWaiting: z.boolean().optional(),
    harness: taskHarnessSchema
  })
  .strict()
  .optional();

// Agent Swarm parameters a request may override; values are clamped when the swarm is resolved.
const agentSwarmAdvancedSchema = z.object({
  maxLanesPerParent: z.number().int(),
  maxDepth: z.number().int(),
  maxRunningLanes: z.number().int(),
  laneMaxSteps: z.number().int().nullable(),
  reconNudgeSteps: z.number().int(),
  forkCompactionThresholdTokens: z.number().int(),
  laneSummaryMaxTokens: z.number().int(),
  assemblyHintTokens: z.number().int(),
  dormantLaneTurns: z.number().int(),
  autoCheck: z.boolean(),
  budgetReservePercent: z.number().int(),
  laneWrapUpPercent: z.number().int()
}).strict().partial();

const workflowFields = {
  routerId: z.string().min(1).max(240).nullable().optional(),
  spawnEffort: z.number().int().min(AGENT_SWARM_SPAWN_EFFORT_MIN).max(AGENT_SWARM_SPAWN_EFFORT_MAX).optional(),
  budgetsEnabled: z.boolean().optional(),
  tokenBudget: z.number().int().min(0).max(AGENT_SWARM_MAX_TOKEN_BUDGET).nullable().optional()
    .transform((value) => (value === 0 ? null : value)),
  timeBudgetMinutes: z.number().int().positive().max(AGENT_SWARM_MAX_TIME_BUDGET_MINUTES).nullable().optional(),
  advanced: agentSwarmAdvancedSchema.nullable().optional(),
  // Sent by clients from before Long Horizon's Clarify stage was removed; ignored.
  enableClarifyPhase: z.boolean().optional(),
  enableReviewPhase: z.boolean().optional()
};

export const taskWorkflowCreateSchema = z
  .object({
    type: z.enum(["long_horizon", "deep_research", "quality_control", "agent_swarm"]),
    ...workflowFields
  })
  .strict()
  .optional();

export const taskWorkflowPatchSchema = z
  .object({
    type: z.enum(["standard", "long_horizon", "deep_research", "quality_control", "agent_swarm"]),
    ...workflowFields
  })
  .strict()
  .optional();

export const taskParametersPatchBody = z
  .object({
    maxSteps: z.number().int().positive().nullable().optional(),
    timeLimitSeconds: z.number().int().min(60).max(7 * 24 * 60 * 60).nullable().optional(),
    schedule: taskSchedulePatchSchema,
    workflow: taskWorkflowPatchSchema,
    tools: taskToolOptionsSchema,
    allowWaiting: z.boolean().optional(),
    harness: taskHarnessSchema
  })
  .strict();

// Chosen when the task is created and kept for all of its runs.
const taskRestrictionsSchema = z
  .object({
    readOnly: z.boolean().optional(),
    networkDisabled: z.boolean().optional()
  })
  .strict()
  .optional();

const sendAtSchema = z.string().datetime({ offset: true })
  .refine((value) => Date.parse(value) > Date.now(), "Choose a send time in the future.").optional();

export const createTaskBodySchema = z.object({
  sendAt: sendAtSchema,
  taskId: z.string().uuid().optional(),
  title: z.string().max(240).optional(),
  message: z.string().min(1),
  quickMode: z.boolean().optional(),
  incognito: z.boolean().optional(),
  restrictions: taskRestrictionsSchema,
  interactiveCanvasId: z.string().uuid().nullable().optional(),
  interactiveCanvasIntent: z.enum(["create", "update", "view"]).optional(),
  attachments: taskAttachmentsSchema,
  clientTimezone: z.string().min(1).max(120).optional(),
  tools: taskToolOptionsSchema,
  agent: taskAgentSelectionSchema,
  schedule: taskScheduleCreateSchema,
  parameters: taskParametersSchema,
  workflow: taskWorkflowCreateSchema,
  executionTarget: taskExecutionTargetSchema.optional()
});

export const postTaskMessageBody = z.object({
  sendAt: sendAtSchema,
  message: z.string().min(1),
  interactiveCanvasId: z.string().uuid().nullable().optional(),
  interactiveCanvasIntent: z.enum(["create", "update", "view"]).optional(),
  attachments: taskAttachmentsSchema,
  tools: taskToolOptionsSchema,
  agent: taskAgentSelectionSchema,
  // Only for a Project Master: the agent its tasks run on. A null id means the workspace default.
  taskAgent: z.object({ id: z.string().min(1).max(240).nullable() }).optional()
});

export const patchTaskBody = z.object({
  title: z.string().max(240).nullable().optional(),
  folderId: z.string().uuid().nullable().optional(),
  folderSortOrder: z.number().finite().optional(),
  executionTarget: taskExecutionTargetSchema.optional()
}).strict();

export const editTaskMessageBody = z
  .object({
    message: z.string().min(1).optional(),
    content: z.string().min(1).optional(),
    interactiveCanvasId: z.string().uuid().nullable().optional(),
    interactiveCanvasIntent: z.enum(["create", "update", "view"]).optional(),
    attachments: taskAttachmentsSchema,
    tools: taskToolOptionsSchema,
    agent: taskAgentSelectionSchema
  })
  .refine((value) => typeof value.message === "string" || typeof value.content === "string", {
    message: "message is required"
  });

export const CONTINUE_TASK_PROMPT = "Continue.";
const DEFAULT_MAX_ACTIVE_RECURRING_TASKS_PER_ENV = 10;
const DEFAULT_MAX_ACTIVE_RECURRING_TASKS_PER_WORKSPACE = 50;

export interface TaskScheduleResponseFields {
  schedule_mode: "scheduled" | "infinite" | null;
  schedule_state: "active" | "paused" | "cancelled" | null;
  schedule_repeat_cron: string | null;
  schedule_timezone: string | null;
  schedule_next_run_at: string | null;
  schedule_pending_run: boolean | null;
  schedule_run_timeout_seconds: number | null;
  schedule_run_deadline_at: string | null;
}

export function normalizeTriggerSource(rawSource: string): TaskSource {
  if (rawSource === "telegram" || rawSource === "discord" || rawSource === "github" || rawSource === "email") {
    return rawSource;
  }

  return "web";
}

export function normalizeRecurringToolOptions(rawValue: unknown): RecurringToolOptions | undefined {
  if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
    return undefined;
  }

  const raw = rawValue as Record<string, unknown>;
  const normalized: RecurringToolOptions = {};

  if (raw.webSearch === true) normalized.webSearch = true;
  if (raw.memorySearch === true) normalized.memorySearch = true;
  if (raw.scheduleTask === true) normalized.scheduleTask = true;
  if (raw.subtasks === true) normalized.subtasks = true;
  if (raw.computerUse === true) normalized.computerUse = true;
  if (raw.interactiveCanvas === true) normalized.interactiveCanvas = true;

  if (Array.isArray(raw.enabledSkills)) {
    const enabledSkills = raw.enabledSkills
      .filter((skill): skill is string => typeof skill === "string")
      .map((skill) => skill.trim())
      .filter((skill) => skill.length > 0)
      .filter((skill) => isSkillEnabledByConfig(config, skill));
    if (enabledSkills.length > 0) {
      normalized.enabledSkills = Array.from(new Set(enabledSkills));
    }
  }

  if (Array.isArray(raw.enabledSources)) {
    const enabledSources = raw.enabledSources
      .filter((source): source is string => typeof source === "string")
      .map((source) => source.trim())
      .filter((source) => source.length > 0);
    if (enabledSources.length > 0) {
      normalized.enabledSources = Array.from(new Set(enabledSources));
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined;
}

export async function assertRecurringTaskLimits(workspaceId: string, environmentId: string): Promise<void> {
  const maxPerEnvironment = config.limits.maxActiveRecurringTasksPerEnv ?? DEFAULT_MAX_ACTIVE_RECURRING_TASKS_PER_ENV;
  const maxPerWorkspace =
    config.limits.maxActiveRecurringTasksWorkspace ?? DEFAULT_MAX_ACTIVE_RECURRING_TASKS_PER_WORKSPACE;

  const [envCountRes, wsCountRes] = await Promise.all([
    query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
         FROM task_schedules ts
         JOIN tasks t ON t.id = ts.task_id
        WHERE ts.schedule_state = 'active'
          AND t.environment_id = $1
          AND t.trashed_at IS NULL`,
      [environmentId]
    ),
    query<{ count: number }>(
      `SELECT COUNT(*)::int AS count
         FROM task_schedules ts
         JOIN tasks t ON t.id = ts.task_id
        WHERE ts.schedule_state = 'active'
          AND t.workspace_id = $1
          AND t.trashed_at IS NULL`,
      [workspaceId]
    )
  ]);

  const activeInEnvironment = envCountRes.rows[0]?.count ?? 0;
  const activeInWorkspace = wsCountRes.rows[0]?.count ?? 0;

  if (activeInEnvironment >= maxPerEnvironment) {
    throw new Error(`Active recurring task limit reached for environment (${maxPerEnvironment})`);
  }
  if (activeInWorkspace >= maxPerWorkspace) {
    throw new Error(`Active recurring task limit reached for workspace (${maxPerWorkspace})`);
  }
}

export function uniqueIdsPreserveOrder(ids: string[]): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const id of ids) {
    if (seen.has(id)) {
      continue;
    }
    seen.add(id);
    ordered.push(id);
  }
  return ordered;
}

export function buildEntitlementExceededPayload(
  status: Awaited<ReturnType<typeof getPromptEntitlementStatus>>
): Record<string, unknown> {
  if (status.mode === "subscription") {
    return {
      error: status.reason ?? "Subscription usage limit reached.",
      mode: status.mode,
      limit: status.monthlyWeightedTokenLimit,
      used: status.monthlyWeightedTokenUsed,
      subscriptionUsageLimitExceeded: status.subscriptionUsageLimitExceeded
    };
  }

  return {
    error: status.reason ?? "Lifetime free message quota exceeded.",
    mode: status.mode,
    limit: status.freeMessageLimit,
    used: status.freeMessagesUsed
  };
}

async function decideRecurringRunNow(input: {
  taskId: string;
  forceActivate?: boolean;
}): Promise<
  | {
      mode: "ready";
      taskSource: TaskSource;
      runMode: "scheduled_auto" | "infinite_auto";
      toolOptionsOverride: RecurringToolOptions | undefined;
    }
  | {
      mode: "pending";
    }
> {
  return withTransaction(async (client) => {
    const taskRes = await client.query<{ status: string; source: string }>(
      `SELECT status, source
         FROM tasks
        WHERE id = $1
        FOR UPDATE`,
      [input.taskId]
    );
    if ((taskRes.rowCount ?? 0) === 0) {
      throw new Error("Task not found");
    }

    const scheduleRes = await client.query<{
      mode: "scheduled" | "infinite";
      schedule_state: "active" | "paused" | "cancelled";
      enabled_tools_json: unknown;
      run_timeout_seconds: number | null;
    }>(
      `SELECT mode, schedule_state, enabled_tools_json, run_timeout_seconds
         FROM task_schedules
        WHERE task_id = $1
        FOR UPDATE`,
      [input.taskId]
    );
    if ((scheduleRes.rowCount ?? 0) === 0) {
      throw new Error("Task is not scheduled");
    }

    const schedule = scheduleRes.rows[0];
    const shouldActivate = input.forceActivate === true;
    if (!shouldActivate && schedule.schedule_state !== "active") {
      throw new Error("Task schedule is paused");
    }

    await client.query(
      `UPDATE task_schedules
          SET schedule_state = CASE WHEN $2 THEN 'active' ELSE schedule_state END,
              cancelled_at = CASE WHEN $2 THEN NULL ELSE cancelled_at END,
              run_deadline_at = CASE
                WHEN $2
                  AND mode = 'infinite'
                  AND run_timeout_seconds IS NOT NULL
                THEN now() + make_interval(secs => run_timeout_seconds)
                ELSE run_deadline_at
              END,
              pending_run = $3,
              updated_at = now()
        WHERE task_id = $1`,
      [
        input.taskId,
        shouldActivate,
        taskRes.rows[0].status === "running"
          || taskRes.rows[0].status === "starting"
          || taskRes.rows[0].status === "queued"
      ]
    );

    if (
      taskRes.rows[0].status === "running"
      || taskRes.rows[0].status === "starting"
      || taskRes.rows[0].status === "queued"
    ) {
      return { mode: "pending" as const };
    }

    return {
      mode: "ready" as const,
      taskSource: normalizeTriggerSource(taskRes.rows[0].source),
      runMode: schedule.mode === "scheduled" ? "scheduled_auto" as const : "infinite_auto" as const,
      toolOptionsOverride: normalizeRecurringToolOptions(schedule.enabled_tools_json)
    };
  });
}

export async function enqueueRecurringRunNow(input: {
  taskId: string;
  workspaceId: string;
  environmentId: string;
  selectionUserId?: string;
  forceActivate?: boolean;
}): Promise<
  | {
      mode: "enqueued";
      runId: string;
      attemptNo: number;
    }
  | {
      mode: "pending";
    }
> {
  const promptEntitlement = await resolveRecurringRunPromptEntitlement(input.taskId);
  const decision = await decideRecurringRunNow(input);
  if (decision.mode !== "ready") {
    return decision;
  }

  const run = await enqueueRun({
    taskId: input.taskId,
    workspaceId: input.workspaceId,
    environmentId: input.environmentId,
    triggerSource: decision.taskSource,
    mode: decision.runMode,
    toolOptionsOverride: decision.toolOptionsOverride,
    selectionUserId: input.selectionUserId,
    priorityActorUserId: input.selectionUserId,
    dispatchCategory: "followup"
  });
  await recordRecurringRunPromptUsageIfRequired({
    taskId: input.taskId,
    accountableUserId: promptEntitlement.accountableUserId,
    entitlement: promptEntitlement.entitlement
  });

  return {
    mode: "enqueued",
    runId: run.runId,
    attemptNo: run.attemptNo
  };
}

export function buildTaskScheduleResponse(input: TaskScheduleResponseFields) {
  if (!input.schedule_mode) {
    return null;
  }

  return {
    mode: input.schedule_mode,
    state: input.schedule_state,
    repeat: input.schedule_repeat_cron,
    timezone: input.schedule_timezone,
    next_run_at: input.schedule_next_run_at,
    pending_run: input.schedule_pending_run === true,
    run_timeout_seconds: input.schedule_run_timeout_seconds,
    run_deadline_at: input.schedule_run_deadline_at
  };
}
