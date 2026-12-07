import { prepareConversationOrganization, conversationOrganizationPrompt } from "./conversation-organization.js";
import { buildSubagentPrompt } from "../subagents/prompt.js";
import { buildProjectMasterPrompt } from "../project-master/prompt.js";
import { WORKSPACE_DEFAULT_TOOLSET_CANVAS_SKILL_ID as CANVAS_SKILL_ID } from "@meowbert/shared";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { asText, mapMessagesForResponsesInput } from "./utils.js";
import { buildSystemPrompt } from "./prompt.js";
import { toSandboxText } from "@meowbert/shared/docker-sandbox";
import { maybeAutoGenerateTaskTitle } from "./model.js";
import {
  getMessagesAfterLatestCompaction,
  getMessagesForV2ActiveWindow,
  getVisibleMessagesForContextClear,
} from "../context-compaction/index.js";
import { buildContextWindowGuidance } from "../context-management-v2/prompts.js";
import { resolveLongPauseClearSeconds } from "./long-pause-clear.js";
import { buildV2WindowDeveloperItems, recordContextItems, resolveContextManagementState } from "../context-management-v2/window.js";
import { appendPromptEnvelopeDelta, createPromptEnvelope } from "./prompt-envelope.js";
import { ensureRecurringTaskStateFile } from "./recurring-state-file.js";
import { enableRunCapabilities, resolveOnDemandCapabilities } from "./run-capabilities.js";
import { withToolGroups } from "../agent-tools/index.js";
import { createHarnessRunState } from "./harness-run-state.js";
import { resolveRunToolGroups } from "./run-tool-groups.js";
import { resolveAgentTaskInputDir } from "./task-input-dir.js";
import {
  buildWorkflowPromptContext,
  shouldAllowWorkflowFinalResponse,
  shouldAllowWorkflowRequestClarification,
  shouldAllowWorkflowStartLongHorizon,
  shouldAllowWorkflowSubmitResponse,
  shouldAllowWorkflowSubmitReview
} from "../task-workflows/prompts.js";
import { shouldExposeStopTaskForRecurringRun } from "../tasks/recurring-run-utils.js";
import { loadProjectContextPromptData } from "./project-context.js";
import type {
  AgentExecutionContext,
  AgentExecutionState,
  AgentRunTimingState,
  PromptEnvelopeState,
  WorkflowCapabilityState
} from "./execution-types.js";
import { createQuickModeSandboxInitializer, createTimedRunFinalizationInjector } from "./run-transitions.js";
import { resolvePersistentRuntimeEnabled, type PreparedAgentRunContext } from "./runtime.js";
import type { TaskDebugLogger } from "./run-debug-logger.js";
import type { SwarmRunContext } from "../agent-swarm/run-context.js";
import { loadCheckPrompt, loadSwarmGuide } from "../agent-swarm/prompt.js";
import { resolveLaneMaxSteps } from "../agent-swarm/forced-submit.js";
import type { ContextManagementState } from "../context-management-v2/types.js";
import { reportForceIncludeIssues } from "./force-include-issues.js";
import { reportInterruptedToolCalls } from "./interrupted-tool-calls.js";
import type { ResponseInputItem } from "openai/resources/responses/responses";

async function inspectProjectContextDirectory(envRoot: string): Promise<Record<string, unknown>> {
  const resolvedEnvRoot = path.resolve(envRoot);
  const envRootRealPath = await fsPromises.realpath(resolvedEnvRoot).catch(() => null);
  const contextPath = path.resolve(resolvedEnvRoot, "context");
  const contextStats = await fsPromises.lstat(contextPath).catch(() => null);
  const contextEntries = contextStats?.isDirectory()
    ? await fsPromises.readdir(contextPath).catch(() => [])
    : [];

  return {
    envRoot: resolvedEnvRoot,
    envRootRealPath,
    contextPath,
    contextExists: contextStats !== null,
    contextIsDirectory: contextStats?.isDirectory() ?? false,
    contextEntryCount: contextEntries.length,
    contextEntrySample: contextEntries.slice(0, 20)
  };
}

async function loadProjectContextInitData(
  envRoot: string,
  envPayload: Record<string, unknown>,
  isDebugEnabled: () => Promise<boolean>,
  linkedDirectories: Array<{ relativePath: string; absolutePath: string }>
): Promise<{
  projectContext: Awaited<ReturnType<typeof loadProjectContextPromptData>>;
  inspection: Record<string, unknown>;
}> {
  // The directory listing only feeds the debug log, and project storage can be a network mount.
  const [projectContext, inspection] = await Promise.all([
    loadProjectContextPromptData(envRoot, envPayload, linkedDirectories),
    isDebugEnabled().then((enabled) => enabled ? inspectProjectContextDirectory(envRoot) : {})
  ]);

  return {
    projectContext,
    inspection
  };
}

function startTitleGeneration(job: AgentExecutionContext["job"], prepared: PreparedAgentRunContext): void {
  maybeAutoGenerateTaskTitle({
    control: prepared.control,
    models: prepared.models,
    chatGptCodex: prepared.chatGptCodex,
    taskId: job.taskId,
    currentTitle: prepared.snapshot.task.title,
    source: prepared.snapshot.task.source,
    messages: prepared.snapshot.messages,
    taskInputDir: resolveAgentTaskInputDir({ taskDir: prepared.taskDir }),
    memoryMainFile: prepared.memoryMainFile,
    projectMemoryMainFile: prepared.projectMemoryMainFile,
    imageDetail: prepared.snapshot.image_detail ?? "high",
    compatibilityModes: prepared.runtimeQuickModelCompatibilityModes,
    requestTimeoutMs: prepared.snapshot.model_request_timeout_ms,
    abortSignal: prepared.cancellationMonitor.signal
  }).catch(() => {});
}

// A Timed schedule is keep-alive: its cycles end with final_response, unlike an Infinite task's.
function isTimedSchedule(scheduleInfo: AgentExecutionContext["scheduleInfo"]): boolean {
  return scheduleInfo?.mode === "infinite" && (scheduleInfo.runTimeoutSeconds ?? 0) > 0;
}

function createRunTiming(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext,
  scheduleInfo: AgentExecutionContext["scheduleInfo"]
): AgentRunTimingState {
  const isTimedInfiniteRun =
    job.mode === "infinite_auto"
    && scheduleInfo?.mode === "infinite"
    && typeof scheduleInfo.runTimeoutSeconds === "number"
    && scheduleInfo.runTimeoutSeconds > 0;
  const runDeadlineAtMs = isTimedInfiniteRun
    ? (
      scheduleInfo?.runDeadlineAt
        ? new Date(scheduleInfo.runDeadlineAt).getTime()
        : prepared.runStartedAt.getTime() + (scheduleInfo.runTimeoutSeconds ?? 0) * 1000
    )
    : null;
  const runTimeLimitController = isTimedInfiniteRun ? new AbortController() : null;
  const runTimeLimitTimer = runTimeLimitController && runDeadlineAtMs !== null
    ? setTimeout(() => {
      if (!runTimeLimitController.signal.aborted) {
        runTimeLimitController.abort(new Error("RUN_TIME_LIMIT_REACHED"));
      }
    }, Math.max(0, runDeadlineAtMs - Date.now()))
    : null;

  const baseModelAbortSignal = prepared.cancellationMonitor.modelAbortSignal ?? prepared.cancellationMonitor.signal;
  return {
    isTimedInfiniteRun,
    runDeadlineAtMs,
    runTimedOut: false,
    reachedMaxRunSteps: false,
    timedRunFinalizing: false,
    timedRunFinalizationPromptInjected: false,
    runTimeLimitController,
    runTimeLimitTimer,
    runAbortSignal: runTimeLimitController
      ? AbortSignal.any([prepared.cancellationMonitor.signal, runTimeLimitController.signal])
      : prepared.cancellationMonitor.signal,
    modelAbortSignal: runTimeLimitController
      ? AbortSignal.any([baseModelAbortSignal, runTimeLimitController.signal])
      : baseModelAbortSignal
  };
}

function createRunAbortAsserter(prepared: PreparedAgentRunContext, runTiming: AgentRunTimingState): () => Promise<void> {
  return async (): Promise<void> => {
    if (runTiming.isTimedInfiniteRun && runTiming.runDeadlineAtMs !== null && Date.now() >= runTiming.runDeadlineAtMs) {
      runTiming.runTimedOut = true;
      if (runTiming.runTimeLimitController && !runTiming.runTimeLimitController.signal.aborted) {
        runTiming.runTimeLimitController.abort(new Error("RUN_TIME_LIMIT_REACHED"));
      }
      throw new Error("RUN_TIME_LIMIT_REACHED");
    }
    await prepared.cancellationMonitor.assertNotCancelled();
  };
}

function resolveRecurringStateFilePath(input: {
  prepared: PreparedAgentRunContext;
  scheduleInfo: AgentExecutionContext["scheduleInfo"];
  envRoot: string;
}): string | null {
  if (!input.scheduleInfo) {
    return null;
  }

  const objectiveMessage = input.prepared.snapshot.messages.find((message) => message.role === "user");
  return ensureRecurringTaskStateFile({
    taskRootPath: input.prepared.snapshot.task.task_root_path,
    envRoot: input.envRoot,
    schedule: input.scheduleInfo,
    objective: objectiveMessage ? asText(objectiveMessage.content_json) : (input.prepared.snapshot.task.title ?? "")
  });
}

async function resolveWorkflowCapabilities(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext
): Promise<WorkflowCapabilityState> {
  const workflowContext = await prepared.features.loadWorkflow({
    taskId: job.taskId,
    envRoot: prepared.envRoot,
    workspaceId: prepared.snapshot.task.workspace_id
  });

  return {
    workflowContext,
    workflowPromptContext: workflowContext ? buildWorkflowPromptContext(workflowContext, job.mode ?? "default") : null,
    allowWorkflowFinalResponse: shouldAllowWorkflowFinalResponse(workflowContext, job.mode ?? "default"),
    allowWorkflowStartLongHorizon: shouldAllowWorkflowStartLongHorizon(workflowContext, job.mode ?? "default"),
    allowWorkflowRequestClarification: shouldAllowWorkflowRequestClarification(workflowContext, job.mode ?? "default"),
    allowWorkflowSubmitResponse: shouldAllowWorkflowSubmitResponse(workflowContext, job.mode ?? "default"),
    allowWorkflowSubmitReview: shouldAllowWorkflowSubmitReview(workflowContext, job.mode ?? "default")
  };
}

function buildRunSystemPrompt(input: {
  job: AgentExecutionContext["job"];
  prepared: PreparedAgentRunContext;
  taskInputDir: string;
  recurringStateFilePath: string | null;
  allowScheduleTools: boolean;
  allowSubtaskTools: boolean;
  allowStopTask: boolean;
  scheduleInfo: AgentExecutionContext["scheduleInfo"];
  workflow: WorkflowCapabilityState;
  projectContextPromptData: Awaited<ReturnType<typeof loadProjectContextPromptData>>;
  taskNotesEnabled: boolean;
}): string {
  const allowFinalResponseInPrompt = input.workflow.workflowContext
    ? input.workflow.allowWorkflowFinalResponse
    : input.job.mode !== "infinite_auto" || isTimedSchedule(input.scheduleInfo);
  const allowWaitInPrompt = input.prepared.snapshot.task.allow_waiting !== false
    && !input.workflow.workflowContext;
  const interactiveCanvas = input.prepared.snapshot.interactive_canvas;

  const prompt = buildSystemPrompt(
    input.prepared.taskDir,
    input.prepared.envRoot,
    input.prepared.workspaceRoot,
    input.prepared.runtimeEnvironmentPayload,
    {
      sharedDependenciesDirectory: input.prepared.settings.sharedDependenciesDirectory,
      triggerSource: input.prepared.snapshot.task.source,
      memoryEnabled: input.prepared.memoryEnabled,
      thoughtPersistenceEnabled: input.prepared.thoughtPersistenceEnabled,
      memoryMainFilePath: input.prepared.memoryMainFile?.path ?? null,
      memoryMainFileContent: input.prepared.memoryMainFile?.content ?? null,
      memoryMainFileTruncated: input.prepared.memoryMainFile?.truncated ?? false,
      projectMemoryMainFilePath: input.prepared.projectMemoryMainFile?.path ?? null,
      projectMemoryMainFileContent: input.prepared.projectMemoryMainFile?.content ?? null,
      projectMemoryMainFileTruncated: input.prepared.projectMemoryMainFile?.truncated ?? false,
      memoryRecords: input.prepared.memoryRecords,
      allowMemoryRecordWrites: input.prepared.snapshot.task.read_only !== true && input.prepared.isProjectMaster !== true,
      taskNotesEnabled: input.taskNotesEnabled,
      allowFinalResponse: allowFinalResponseInPrompt,
      allowStopTask: input.allowStopTask,
      allowWaitTool: allowWaitInPrompt,
      persistentRuntimeEnabled: resolvePersistentRuntimeEnabled(input.prepared.snapshot.task, input.prepared.runtimeEnvironmentPayload),
      qualityReviewSpecialist: input.prepared.isQualityReviewSpecialist,
      allowScheduleTools: input.allowScheduleTools,
      allowSubtaskTools: input.allowSubtaskTools,
      allowComputerUse: input.prepared.runToolOptions.computerUse === true,
      allowPdfFileTool: !input.prepared.runtimeCompatibilityModes.includes("disablePdfFile"),
      allowMemorySearch: input.prepared.runToolOptions.memorySearch === true,
      allowTaskHistoryTools: input.prepared.memoryEnabled || input.prepared.isProjectMaster === true,
      allowLiveSyncTools: input.prepared.liveSyncFiles.length > 0,
      allowCanvasTools: input.prepared.snapshot.task.read_only !== true
        && input.prepared.runToolOptions.enabledSkills.includes(CANVAS_SKILL_ID),
      taskFilesystemReadOnly: input.prepared.snapshot.task.read_only,
      taskInputDir: input.taskInputDir,
      liveSyncFiles: input.prepared.liveSyncFiles,
      recurringStateFilePath: input.recurringStateFilePath,
      recurringSchedule: input.scheduleInfo
        ? {
            mode: input.scheduleInfo.mode,
            scheduleState: input.scheduleInfo.scheduleState,
            repeat: input.scheduleInfo.repeat,
            timezone: input.scheduleInfo.timezone,
            nextRunAt: input.scheduleInfo.nextRunAt,
            runTimeoutSeconds: input.scheduleInfo.runTimeoutSeconds
          }
        : null,
      githubIntegration: input.prepared.snapshot.github_connection
        ? {
            login: input.prepared.snapshot.github_connection.type === "app"
              ? input.prepared.snapshot.github_connection.app_slug
              : input.prepared.snapshot.github_connection.github_login,
            defaultOrg: input.prepared.snapshot.github_connection.default_org,
            contentsPermission: input.prepared.githubInstallationAccess?.contentsPermission ?? null,
            repositorySelection: input.prepared.githubInstallationAccess?.repositorySelection ?? null,
            canReadContents: input.prepared.githubInstallationAccess?.canReadContents,
            canWriteContents: input.prepared.githubInstallationAccess?.canWriteContents
          }
        : null,
      allowRefreshGitHubToken: input.prepared.hasGitHubAppConnection,
      workflow: input.workflow.workflowPromptContext
        ? {
            workflowType: input.workflow.workflowContext!.workflowType,
            roleSummary: input.workflow.workflowPromptContext.roleSummary,
            section: input.workflow.workflowPromptContext.section,
            embeddedPersonalityIds: input.workflow.workflowPromptContext.embeddedPersonalityIds,
            allowStartLongHorizonTask: input.workflow.allowWorkflowStartLongHorizon,
            allowRequestClarification: input.workflow.allowWorkflowRequestClarification,
            allowSubmitResponse: input.workflow.allowWorkflowSubmitResponse,
            allowSubmitReview: input.workflow.allowWorkflowSubmitReview
          }
        : null,
      projectContext: input.projectContextPromptData,
      interactiveCanvas: interactiveCanvas
        ? {
            id: interactiveCanvas.id,
            name: interactiveCanvas.name,
            rootPath: interactiveCanvas.root_path,
            entryPath: interactiveCanvas.entry_path,
            absolutePath: path.resolve(input.prepared.envRoot, interactiveCanvas.root_path)
          }
        : null
    }
  );
  return input.allowSubtaskTools ? `${prompt}\n\n${buildSubagentPrompt({
    taskId: input.job.taskId, parentId: input.prepared.snapshot.task.parent_task_id,
    depth: input.prepared.snapshot.task.subtask_depth
  })}` : prompt;
}

function buildQuickModeSystemPrompt(isProjectMaster: boolean): string {
  return [
    "You are ChatGPT in Quick mode.",
    "Answer the user directly without using workspace tools, shell commands, file access, browser tools, or sandbox-only capabilities.",
    ...(isProjectMaster ? [] : ["If the request needs project files, uploaded non-image attachments, command execution, code edits, external tools, or persistent workspace context, call `init_sandbox` first."]),
    "Tool results include a `context` string with exact API-reported input-token usage for the model request that produced the tool call. It is one request behind and excludes the current response and tool result.",
    "Images that were attached by the user may already be included in the conversation. Other uploaded files become accessible after `init_sandbox`."
  ].join("\n");
}

async function resolveRunConversation(input: {
  job: AgentExecutionContext["job"];
  prepared: PreparedAgentRunContext;
  taskInputDir: string;
  isManualClear: boolean;
}): Promise<{
  mappedConversationItems: ResponseInputItem[];
  resolvedContextManagement: { state: ContextManagementState; conversationItems: ResponseInputItem[] };
  forceIncludeIssues: string[];
}> {
  const { job, prepared, isManualClear } = input;
  const forceIncludeIssues: string[] = [];
  const frozenContextManagementVersion = await prepared.control.context.freezeVersion(
    prepared.requestedContextManagementVersion,
    prepared.runtimeModel
  );
  const activeContextMessages = isManualClear
    ? getVisibleMessagesForContextClear(prepared.snapshot.messages)
    : frozenContextManagementVersion === "v2"
      ? getMessagesForV2ActiveWindow(prepared.snapshot.messages)
      : getMessagesAfterLatestCompaction(prepared.snapshot.messages);
  const mappedConversationItems = await mapMessagesForResponsesInput(
    activeContextMessages,
    input.taskInputDir,
    prepared.snapshot.image_detail ?? "high",
    {
      quickMode: prepared.quickMode,
      sendMetadataToModel: prepared.snapshot.send_metadata_to_model,
      projectRoot: prepared.envRoot,
      onForceIncludeIssue: (issue) => forceIncludeIssues.push(issue),
      ...(prepared.settings.sandboxPdfPreparation ? { pdfRuntime: { sandbox: prepared.sandbox, scratchDir: prepared.taskScratchDir } } : {})
    }
  );
  const resolvedContextManagement = await resolveContextManagementState(prepared.control.context, {
    taskId: job.taskId,
    requestedVersion: frozenContextManagementVersion,
    runtimeModel: prepared.runtimeModel,
    branchLeafMessageId: prepared.snapshot.branch_leaf_message_id,
    seedItems: isManualClear ? [] : mappedConversationItems,
    skipHistoryReplay: isManualClear
  });
  return { mappedConversationItems, resolvedContextManagement, forceIncludeIssues };
}

// The stable prefix of an ordinary run, plus the window notes and live state at the start of its
// conversation. Swarm agents get the swarm guide, which covers the lane role too, so lanes forked
// from this prefix inherit it unchanged; Check lanes are fresh reviewers and get the Check prompt.
async function buildRunPromptEnvelope(input: {
  systemPrompt: string;
  prepared: PreparedAgentRunContext;
  workflow: WorkflowCapabilityState;
  swarm: SwarmRunContext | null;
  organization: Awaited<ReturnType<typeof prepareConversationOrganization>>;
  contextManagement: ContextManagementState;
  conversationItems: ResponseInputItem[];
}): Promise<ReturnType<typeof createPromptEnvelope>> {
  const { prepared, organization } = input;
  const promptEnvelope = createPromptEnvelope(input.systemPrompt);
  if (prepared.settings.workspaceRelocationNote) appendPromptEnvelopeDelta(promptEnvelope, { reason: "workspace-relocation", content: prepared.settings.workspaceRelocationNote });
  if (organization) appendPromptEnvelopeDelta(promptEnvelope, { reason: "conversation-organization", content: conversationOrganizationPrompt(organization) });
  if (prepared.isProjectMaster) appendPromptEnvelopeDelta(promptEnvelope, { reason: "project-master", content: buildProjectMasterPrompt() });
  const workflowPrompt = input.workflow.workflowPromptContext;
  const guide = input.swarm
    ? input.swarm.lane?.kind === "check" ? loadCheckPrompt(input.swarm.lane.review_effort ?? "standard") : loadSwarmGuide()
    : workflowPrompt?.guide;
  if (guide) {
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "workflow-guide", role: "developer", content: guide });
  }
  if (input.contextManagement.version === "v2") {
    input.conversationItems.unshift(
      ...(await buildV2WindowDeveloperItems(prepared.control.context, {
        state: input.contextManagement,
        agentName: prepared.runtimeAgentId ?? "main"
      })),
      { role: "developer", content: buildContextWindowGuidance({
        historySearch: prepared.historySearchEnabled,
        historyFiles: prepared.isProjectMaster !== true,
        clearAfterPauseSeconds: resolveLongPauseClearSeconds(prepared)
      }) }
    );
  }
  if (workflowPrompt?.liveState) {
    const item: ResponseInputItem = { role: "developer", content: workflowPrompt.liveState };
    if (input.contextManagement.version === "v2") {
      await recordContextItems(prepared.control.context, input.contextManagement, [item]);
    }
    input.conversationItems.push(item);
    prepared.runPersistedItems.push(item);
  }
  return promptEnvelope;
}

async function markRunStarted(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext,
  debugLogger: TaskDebugLogger
): Promise<void> {
  await prepared.cancellationMonitor.assertNotCancelled();
  startTitleGeneration(job, prepared);
  await debugLogger.log("Started background task title generation.", {
    stage: "init.title_generation",
    phase: "start"
  });
  if (!(await prepared.control.setTaskStatus("running"))) {
    throw new Error("TASK_CANCELLED");
  }
  await debugLogger.log("Task status set to running.", {
    stage: "init.status",
    phase: "success",
    status: "running"
  });

  const scheduleInfo = prepared.scheduleInfo;
  await debugLogger.log(scheduleInfo ? "Loaded task schedule state." : "No task schedule state configured.", {
    stage: "init.schedule",
    phase: "success",
    hasSchedule: scheduleInfo !== null,
    scheduleMode: scheduleInfo?.mode ?? null,
    scheduleState: scheduleInfo?.scheduleState ?? null
  });
}

/** Which tools and tool groups this run may use, its step cap, and its recurring state file. */
function resolveRunToolAccess(prepared: PreparedAgentRunContext, runTiming: AgentRunTimingState) {
  const scheduleInfo = prepared.scheduleInfo;
  const harness = createHarnessRunState(prepared.harness);
  // A task already using a tool group keeps it loaded; others load it on demand.
  const toolGroups = resolveRunToolGroups({
    readOnly: prepared.snapshot.task.read_only === true,
    scheduleTaskEnabled: prepared.runToolOptions.scheduleTask === true,
    isProjectMaster: prepared.isProjectMaster === true,
    scheduleInfo,
    harness
  });
  const loadedToolGroups = new Set<string>(toolGroups.loaded);
  const onDemandCapabilities = resolveOnDemandCapabilities(prepared, toolGroups.onDemand);
  const enableSkillById = withToolGroups(prepared.enableSkillById, toolGroups.allowed, loadedToolGroups);
  const allowSubtaskTools = prepared.snapshot.task.read_only !== true && prepared.runToolOptions.subtasks === true;
  const allowStopTask = shouldExposeStopTaskForRecurringRun({
    hasSchedule: scheduleInfo !== null,
    scheduleState: scheduleInfo?.scheduleState ?? null,
    isTimedInfiniteRun: runTiming.isTimedInfiniteRun
  });
  const { maxSteps } = prepared.settings;
  return {
    harness,
    allowScheduleTools: toolGroups.allowScheduleTools,
    allowHarnessSettings: toolGroups.allowHarnessSettings,
    loadedToolGroups,
    onDemandCapabilities,
    enableSkillById,
    allowSubtaskTools,
    allowStopTask,
    maxRunSteps: Math.min(maxSteps, prepared.snapshot.task.max_steps_override ?? maxSteps),
    recurringStateFilePath: resolveRecurringStateFilePath({ prepared, scheduleInfo, envRoot: prepared.envRoot })
  };
}

type RunToolAccess = ReturnType<typeof resolveRunToolAccess>;

function resolveRunWorkflow(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext,
  debugLogger: TaskDebugLogger
): Promise<WorkflowCapabilityState> {
  return debugLogger.stage({
    stage: "init.workflow",
    startMessage: "Resolving workflow capabilities.",
    successMessage: "Resolved workflow capabilities.",
    run: () => resolveWorkflowCapabilities(job, prepared),
    successPayload: (resolvedWorkflow) => ({
      workflowType: resolvedWorkflow.workflowContext?.workflowType ?? null,
      allowWorkflowFinalResponse: resolvedWorkflow.allowWorkflowFinalResponse,
      allowWorkflowStartLongHorizon: resolvedWorkflow.allowWorkflowStartLongHorizon,
      allowWorkflowRequestClarification: resolvedWorkflow.allowWorkflowRequestClarification,
      allowWorkflowSubmitResponse: resolvedWorkflow.allowWorkflowSubmitResponse,
      allowWorkflowSubmitReview: resolvedWorkflow.allowWorkflowSubmitReview
    })
  });
}

/**
 * The run's swarm context and starting conversation. A forked swarm lane starts from its seed;
 * other runs rebuild the conversation and report tool calls a previous run left unfinished.
 */
async function resolveRunStartingConversation(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext,
  taskInputDir: string
) {
  const swarm = await prepared.features.loadSwarm(
    prepared.snapshot.task,
    prepared.snapshot.platform_model_routers ?? [],
    { preservePark: job.mode === "compact_only" }
  );
  const laneRun = swarm?.lane && swarm.lane.kind !== "check"
    ? await prepared.features.prepareLaneRun({
      contextStore: prepared.control.context,
      taskId: job.taskId,
      swarm,
      messages: prepared.snapshot.messages,
      branchLeafMessageId: prepared.snapshot.branch_leaf_message_id,
      runtimeModel: prepared.runtimeModel
    })
    : null;
  const isManualClear = job.mode === "compact_only" && job.contextAction === "clear";
  const { mappedConversationItems, resolvedContextManagement, forceIncludeIssues } = laneRun
    ? { mappedConversationItems: [], resolvedContextManagement: { state: laneRun.contextManagement, conversationItems: laneRun.conversationItems }, forceIncludeIssues: [] }
    : await resolveRunConversation({ job, prepared, taskInputDir, isManualClear });
  const conversationItems = resolvedContextManagement.conversationItems;
  await prepared.cancellationMonitor.assertNotCancelled();
  if (job.mode !== "compact_only") {
    prepared.currentLeafMessageId = await reportInterruptedToolCalls({
      prepared,
      contextManagement: resolvedContextManagement.state,
      conversationItems
    });
    prepared.currentLeafMessageId = await reportForceIncludeIssues(prepared.control, prepared.currentLeafMessageId, forceIncludeIssues);
  }

  return {
    swarm,
    laneRun,
    // Only a lane's initial window shares its parent's fork prefix and frozen tools; rolled-over windows run normally.
    usingLaneSeed: Boolean(laneRun && laneRun.contextManagement.previousWindowId === null),
    manualClearItems: isManualClear ? mappedConversationItems : null,
    contextManagement: resolvedContextManagement.state,
    conversationItems
  };
}

type RunStartingConversation = Awaited<ReturnType<typeof resolveRunStartingConversation>>;

function loadRunProjectContext(prepared: PreparedAgentRunContext, debugLogger: TaskDebugLogger) {
  return debugLogger.stage({
    stage: "init.project_context",
    startMessage: "Loading project context prompt data.",
    successMessage: (result) => result.projectContext
      ? "Loaded project context prompt data."
      : "No project context prompt data found.",
    run: () => loadProjectContextInitData(
      prepared.envRoot,
      prepared.runtimeEnvironmentPayload,
      () => prepared.control.isDebugEnabled(),
      prepared.liveSyncFiles.filter((file) => file.provider === "google-drive" && file.linkKind === "folder").map((file) => ({
        relativePath: file.localRelativePath, absolutePath: path.isAbsolute(file.taskRelativePath) ? file.taskRelativePath : path.resolve(prepared.envRoot, file.localRelativePath)
      }))
    ),
    successPayload: (result) => ({
      hasProjectContext: result.projectContext !== null,
      entryCount: result.projectContext?.entries.length ?? 0,
      ...(result.inspection)
    })
  });
}

/**
 * The run's system prompt and prompt envelope. A forked lane reuses its seed's prefix; a Quick mode
 * run starts on the short Quick prompt and keeps the full one for when its sandbox starts.
 */
async function buildRunPrompts(input: {
  job: AgentExecutionContext["job"];
  prepared: PreparedAgentRunContext;
  debugLogger: TaskDebugLogger;
  taskInputDir: string;
  access: RunToolAccess;
  workflow: WorkflowCapabilityState;
  conversation: RunStartingConversation;
}) {
  const { conversation, debugLogger, job, prepared } = input;
  const { laneRun, usingLaneSeed } = conversation;
  const projectContextInitData = await loadRunProjectContext(prepared, debugLogger);
  const fullSystemPrompt = buildRunSystemPrompt({
    job,
    prepared,
    taskInputDir: input.taskInputDir,
    recurringStateFilePath: input.access.recurringStateFilePath,
    allowScheduleTools: input.access.allowScheduleTools,
    allowSubtaskTools: input.access.allowSubtaskTools,
    allowStopTask: input.access.allowStopTask,
    workflow: input.workflow,
    scheduleInfo: prepared.scheduleInfo,
    projectContextPromptData: projectContextInitData.projectContext,
    taskNotesEnabled: conversation.contextManagement.version === "v2"
  });
  const systemPrompt = toSandboxText(usingLaneSeed
    ? laneRun!.promptEnvelope.baseFrames[0]?.content ?? fullSystemPrompt
    : prepared.quickMode ? buildQuickModeSystemPrompt(prepared.isProjectMaster === true) : fullSystemPrompt);
  await debugLogger.log("Built system prompt.", {
    stage: "init.system_prompt",
    phase: "success",
    promptLength: systemPrompt.length
  });
  const organization = laneRun ? undefined : await prepareConversationOrganization(prepared, job);
  const promptEnvelope = usingLaneSeed
    ? laneRun!.promptEnvelope
    : await buildRunPromptEnvelope({
      systemPrompt,
      prepared,
      workflow: input.workflow,
      swarm: conversation.swarm,
      organization,
      contextManagement: conversation.contextManagement,
      conversationItems: conversation.conversationItems
    });
  return { fullSystemPrompt, systemPrompt, organization, promptEnvelope };
}

async function autoEnableRunCapabilities(input: {
  prepared: PreparedAgentRunContext;
  debugLogger: TaskDebugLogger;
  access: RunToolAccess;
  usingLaneSeed: boolean;
  promptEnvelope: PromptEnvelopeState;
  conversationItems: ResponseInputItem[];
}): Promise<void> {
  const { access, prepared } = input;
  // A lane's prompt notes are already in its inherited prefix; only the tools come back.
  const capabilityEnvelope = input.usingLaneSeed ? createPromptEnvelope("") : input.promptEnvelope;
  await input.debugLogger.stage({
    stage: "init.auto_enable",
    startMessage: "Auto-enabling selected skills and sources.",
    successMessage: "Auto-enabled selected skills and sources.",
    run: () => enableRunCapabilities({
      prepared,
      promptEnvelope: capabilityEnvelope,
      enableSkillById: access.enableSkillById,
      onDemandCapabilities: access.onDemandCapabilities,
      conversationItems: input.conversationItems
    }),
    successPayload: {
      enabledSkillCount: prepared.runToolOptions.enabledSkills.length,
      enabledSourceCount: prepared.runToolOptions.enabledSources.length
    }
  });
}

function createInitialRunState(
  prepared: PreparedAgentRunContext,
  conversation: RunStartingConversation,
  organization: Awaited<ReturnType<typeof prepareConversationOrganization>>
): AgentExecutionState {
  return {
    contextManagement: conversation.contextManagement,
    currentLeafMessageId: prepared.currentLeafMessageId,
    dispatchState: {
      organization,
      conversationItems: conversation.conversationItems,
      runPersistedItems: prepared.runPersistedItems,
      contextUsage: null,
      commandStep: 0,
      finalResponseSegments: []
    },
    hasActualContextUsage: false,
    lastActualContextUsage: null,
    finalResponseFromTool: null,
    waitRequest: null,
    stopRequest: null,
    workflowPauseRequest: null,
    workflowAssistantPauseResponse: null,
    notificationRequested: true,
    quickModeActive: prepared.quickMode,
    stepCount: 0
  };
}

export async function initializeAgentExecution(
  job: AgentExecutionContext["job"],
  prepared: PreparedAgentRunContext,
  debugLogger: TaskDebugLogger
): Promise<AgentExecutionContext> {
  await markRunStarted(job, prepared, debugLogger);
  const scheduleInfo = prepared.scheduleInfo;
  const runTiming = createRunTiming(job, prepared, scheduleInfo);
  const access = resolveRunToolAccess(prepared, runTiming);
  const workflow = await resolveRunWorkflow(job, prepared, debugLogger);
  const taskInputDir = resolveAgentTaskInputDir({
    taskDir: prepared.taskDir,
    workflowTaskDir: workflow.workflowContext?.workflowTaskDir
  });
  prepared.shellEnvOverrides.TASK_INPUT_DIR = taskInputDir;
  const conversation = await resolveRunStartingConversation(job, prepared, taskInputDir);
  const { conversationItems, swarm, usingLaneSeed } = conversation;
  const prompts = await buildRunPrompts({ job, prepared, debugLogger, taskInputDir, access, workflow, conversation });
  const { promptEnvelope } = prompts;
  if (!prepared.quickMode) {
    await autoEnableRunCapabilities({ prepared, debugLogger, access, usingLaneSeed, promptEnvelope, conversationItems });
  }

  const state = createInitialRunState(prepared, conversation, prompts.organization);
  let executionContext: AgentExecutionContext | null = null;
  const initializeQuickModeSandbox = createQuickModeSandboxInitializer({
    prepared,
    promptEnvelope,
    state,
    fullSystemPrompt: prompts.fullSystemPrompt,
    enableSkillById: access.enableSkillById,
    onDemandCapabilities: access.onDemandCapabilities,
    onFullSystemPrompt: (systemPrompt) => {
      if (executionContext) {
        executionContext.systemPrompt = systemPrompt;
      }
    }
  });

  await debugLogger.log("Agent execution context initialized.", {
    stage: "init.complete",
    phase: "success",
    maxRunSteps: access.maxRunSteps,
    conversationItemCount: conversationItems.length
  });

  executionContext = {
    job,
    prepared,
    manualClearItems: conversation.manualClearItems,
    debugLogger,
    taskInputDir,
    scheduleInfo,
    allowScheduleTools: access.allowScheduleTools,
    allowHarnessSettings: access.allowHarnessSettings,
    harness: access.harness,
    loadedToolGroups: access.loadedToolGroups,
    enableSkillById: access.enableSkillById,
    onDemandCapabilities: access.onDemandCapabilities,
    allowSubtaskTools: access.allowSubtaskTools,
    allowStopTask: access.allowStopTask,
    maxRunSteps: swarm?.lane ? resolveLaneMaxSteps(swarm.settings.advanced.laneMaxSteps, access.maxRunSteps) : access.maxRunSteps,
    recurringStateFilePath: access.recurringStateFilePath,
    workflow,
    swarm,
    laneSeed: usingLaneSeed ? conversation.laneRun!.seed : null,
    systemPrompt: prompts.systemPrompt,
    promptEnvelope,
    runTiming,
    state,
    assertRunNotAborted: createRunAbortAsserter(prepared, runTiming),
    injectTimedRunFinalizationPrompt: createTimedRunFinalizationInjector(promptEnvelope, runTiming),
    initializeQuickModeSandbox
  };
  return executionContext;
}
