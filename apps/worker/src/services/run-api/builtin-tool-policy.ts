import type { Tool } from "openai/resources/responses/responses";
import { buildResponseTools, HARNESS_SETTINGS_TOOL_GROUP_ID, TASK_SCHEDULING_TOOL_GROUP_ID, TASK_TITLE_FUNCTION_TOOL, WEB_SEARCH_TOOL } from "@meowbert/run-executor/agent-tools/index";
import { buildCodeModeToolSet } from "@meowbert/run-executor/code-mode/code-mode-tools";
import { resolveRunToolOptions } from "@meowbert/run-executor/agent/runtime";
import { COMPACTION_TOOL_NAME, COMPACTION_OUTPUT_SCHEMA } from "@meowbert/run-executor/context-compaction/shared";
import {
  BRIDGE_MAX_RUN_SHELL_TIMEOUT_SECONDS,
  getPersistentRuntimeEnabled,
  isBridgeTaskExecutionTarget,
  normalizeWorkspaceFileHost,
  workspaceFileFeatures,
  type PlatformModelRouter
} from "@meowbert/shared";
import type { SwarmToolSet } from "@meowbert/run-executor/agent-tools/swarm";
import { shouldExposeStopTaskForRecurringRun } from "@meowbert/run-executor/tasks/recurring-run-utils";
import type { ServerRunState } from "../run-host/bootstrap.js";

export interface DeviceToolConsent { hostShell?: boolean; hostBrowser?: boolean; computerUse?: boolean }

// The swarm tools a swarm run sends: Check lanes get their own set.
export interface RunSwarmTools { set: SwarmToolSet; router: PlatformModelRouter | null }

// Union of tools reachable during this run, including lazy tool groups and context recovery.
// The executor may send a subset each turn; parameter schemas still come from these definitions.
export function builtinRunTools(state: ServerRunState, consent: DeviceToolConsent, swarm: RunSwarmTools | null = null): Tool[] {
  const { bootstrap, snapshot, job } = state;
  const local = job.executionTarget?.kind === "local";
  const host = local && job.executionTarget?.kind === "local" && job.executionTarget.mode === "host";
  const features = workspaceFileFeatures(normalizeWorkspaceFileHost(bootstrap.fileHost));
  const options = resolveRunToolOptions(snapshot, job, bootstrap.memoryEnabled);
  if (!features.memorySearch || bootstrap.embeddingFeatures?.memorySearchEnabled === false) options.memorySearch = false;
  const bridgeDriven = isBridgeTaskExecutionTarget(job.executionTarget) || bootstrap.runtime.modelType === "agy_acp";
  const maximum = bridgeDriven
    ? BRIDGE_MAX_RUN_SHELL_TIMEOUT_SECONDS
    : Math.max(1, Math.floor(snapshot.shell_tool_max_timeout_ms / 1000));
  const schedule = bootstrap.scheduleInfo ?? null;
  const allowStopTask = shouldExposeStopTaskForRecurringRun({ hasSchedule: schedule !== null, scheduleState: schedule?.scheduleState ?? null,
    isTimedInfiniteRun: job.mode === "infinite_auto" && schedule?.mode === "infinite" && (schedule.runTimeoutSeconds ?? 0) > 0 });
  const tools: Tool[] = [];
  for (const organization of [false, true]) {
    const ordinary = buildResponseTools(options, [], {
      allowFinalResponse: true, allowSendMessage: true, allowWaitTool: snapshot.task.allow_waiting !== false, allowStopTask,
      allowScheduleTools: snapshot.task.read_only !== true, loadedToolGroups: [TASK_SCHEDULING_TOOL_GROUP_ID, HARNESS_SETTINGS_TOOL_GROUP_ID],
      allowHarnessSettings: snapshot.task.read_only !== true && bootstrap.harness?.agentMayChange === true,
      allowSubtaskTools: !local, allowPdfFileTool: !host && !bootstrap.runtime.compatibilityModes.includes("disablePdfFile"),
      allowHistorySearch: bootstrap.embeddingFeatures?.historySearchEnabled === true,
      newMessageOrganizationEnabled: organization, allowTaskHistoryTools: bootstrap.memoryEnabled,
      allowProjectMasterTools: !local && bootstrap.isProjectMaster,
      projectMasterTaskRouter: bootstrap.projectMasterTaskAgent?.router ?? null,
      allowLiveSyncTools: bootstrap.liveSyncFiles.length > 0,
      allowLiveSyncFileTools: features.linkedSources,
      allowDriveFolderSearch: bootstrap.driveStorageSearch === true
        || bootstrap.liveSyncFiles.some((file) => file.provider === "google-drive" && file.linkKind === "folder"),
      allowLiveSyncFileVersions: bootstrap.liveSyncFiles.some((file) => file.provider === "google-drive"),
      allowCanvasTools: features.canvases && !snapshot.task.read_only && options.enabledSkills.includes("html-canvas"),
      allowFileIndexTools: bootstrap.memoryEnabled, allowFileIndexSave: !snapshot.task.read_only,
      allowComputerLocalShell: !local, allowComputerVisualTools: !local || consent.computerUse === true,
      allowHostShell: local && consent.hostShell === true, allowRefreshGitHubToken: bootstrap.github.hasAppConnection,
      allowSubmitResponse: !local, allowSubmitReview: !local,
      runShellMaxTimeoutSeconds: maximum,
      allowPersistentShellSessions: getPersistentRuntimeEnabled(bootstrap.runtime.environmentPayload),
      useClaudeWebSearch: bootstrap.runtime.modelType === "claude" || isBridgeTaskExecutionTarget(job.executionTarget),
      nativeExternalWebSearch: bootstrap.runtime.modelType === "agy_acp",
      nativeFileViewing: !local && bootstrap.runtime.modelType === "agy_acp",
      allowContextReplaceCalls: bootstrap.runtime.modelType !== "agy_acp",
      ...(swarm ? { swarmTools: swarm.set, swarmRouter: swarm.router, swarmFreshOnly: bootstrap.runtime.modelType === "agy_acp" } : {})
    });
    tools.push(...ordinary, ...buildResponseTools(options, [], { quickModeActive: true, newMessageOrganizationEnabled: organization }),
      ...buildCodeModeToolSet(ordinary, maximum).responseTools);
  }
  return tools;
}

export function auxiliaryTools(purpose: string, options?: { allowBridgeHostedWebSearch?: boolean }): Tool[] {
  if (purpose === "title") return [TASK_TITLE_FUNCTION_TOOL];
  if (purpose === "compaction") return [{ type: "function", name: COMPACTION_TOOL_NAME, strict: true,
    parameters: COMPACTION_OUTPUT_SCHEMA, description: "" }];
  if (purpose === "web_search" && options?.allowBridgeHostedWebSearch) return [WEB_SEARCH_TOOL];
  return [];
}
