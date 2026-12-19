import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { ProjectCanvasSummary, TaskAttachment, TaskToolOptions } from "../../../lib/types";
import { joinTaskMessage } from "../../../lib/utils";
import type { TaskInputDraft } from "../../../task/taskInputDrafts";
import { buildCreateTaskParametersPayload, buildCreateTaskSchedulePayload } from "../../../task/taskParameters";
import { buildCreateTaskRestrictionsPayload } from "../../../task/taskRestrictions";
import { buildCanvasAttachment } from "./useComposerCanvas";
import type { ComposerModes } from "./composerModes";

export interface ComposerTaskRequestInput {
  draft: TaskInputDraft;
  pendingTaskId: string;
  toolOptions: TaskToolOptions;
  attachments: TaskAttachment[];
  modes: ComposerModes;
  canvas: ProjectCanvasSummary | null;
  selectedAgentId: string | null;
  workspaceMemoryEnabled: boolean;
  networkAlreadyOff: boolean;
  isDesktop: boolean;
  isLocalTarget: boolean;
  sendAt?: string;
}

function buildToolsPayload(input: ComposerTaskRequestInput): Record<string, unknown> | null {
  const { toolOptions } = input;
  const toolsPayload: Record<string, unknown> = {};
  if (toolOptions.webSearch) toolsPayload.webSearch = true;
  if (input.workspaceMemoryEnabled && toolOptions.memorySearch) toolsPayload.memorySearch = true;
  if (toolOptions.scheduleTask) toolsPayload.scheduleTask = true;
  if (toolOptions.subtasks) toolsPayload.subtasks = true;
  if (input.isDesktop && toolOptions.computerUse) toolsPayload.computerUse = true;
  if (toolOptions.enabledSkills.length > 0) toolsPayload.enabledSkills = toolOptions.enabledSkills;
  if (toolOptions.enabledSources.length > 0) toolsPayload.enabledSources = toolOptions.enabledSources;
  return Object.keys(toolsPayload).length > 0 ? toolsPayload : null;
}

/** The target to send: cloud off the desktop, and a bridge target only for tasks bridge mode supports. */
function resolveExecutionTarget(input: ComposerTaskRequestInput): TaskExecutionTarget {
  const rawExecutionTarget: TaskExecutionTarget = input.isDesktop ? input.draft.executionTarget : { kind: "cloud" };
  const bridgeAllowed = input.modes.isStandardWorkflow && !input.modes.hasSchedule && !input.toolOptions.subtasks;
  return rawExecutionTarget.kind === "local" && rawExecutionTarget.bridge && !bridgeAllowed
    ? { kind: "local", deviceId: rawExecutionTarget.deviceId, mode: rawExecutionTarget.mode }
    : rawExecutionTarget;
}

function buildWorkflowPayload(workflow: TaskInputDraft["workflow"]): Record<string, unknown> | null {
  if (workflow.type === "standard") {
    return null;
  }
  if (workflow.type === "agent_swarm") {
    return {
      type: workflow.type,
      ...(workflow.routerId !== undefined ? { routerId: workflow.routerId } : {}),
      spawnEffort: workflow.spawnEffort,
      budgetsEnabled: workflow.budgetsEnabled === true,
      tokenBudget: workflow.tokenBudget,
      timeBudgetMinutes: workflow.timeBudgetMinutes,
      ...(workflow.advanced ? { advanced: workflow.advanced } : {})
    };
  }
  return {
    type: workflow.type,
    tokenBudget: workflow.tokenBudget,
    timeBudgetMinutes: workflow.timeBudgetMinutes,
    enableReviewPhase: workflow.enableReviewPhase
  };
}

/** The attachments to send, with the worked-on canvas added unless it is already attached. */
function withCanvasAttachment(attachments: TaskAttachment[], canvas: ProjectCanvasSummary | null): TaskAttachment[] {
  const canvasAttachment = canvas ? buildCanvasAttachment(canvas) : null;
  const alreadyAttached = attachments.some((attachment) => (
    attachment.kind === "canvas" && attachment.relativePath === canvasAttachment?.relativePath
  ));
  return canvasAttachment && !alreadyAttached ? [...attachments, canvasAttachment] : attachments;
}

/** The body of the create-task request for a New Task draft; throws for combinations local runs refuse. */
export function buildComposerTaskRequest(input: ComposerTaskRequestInput): Record<string, unknown> {
  const { draft, modes } = input;
  const toolsPayload = buildToolsPayload(input);
  const clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const schedulePayload = modes.isStandardWorkflow ? buildCreateTaskSchedulePayload(draft.taskParameters) : undefined;
  const parametersPayload = buildCreateTaskParametersPayload(draft.taskParameters);
  const restrictionsPayload = buildCreateTaskRestrictionsPayload({
    ...modes.effectiveRestrictions,
    networkDisabled: modes.effectiveRestrictions.networkDisabled && !input.networkAlreadyOff
  });
  const executionTarget = resolveExecutionTarget(input);
  if (input.isLocalTarget && ((!modes.isStandardWorkflow && draft.workflow.type !== "agent_swarm") || input.toolOptions.subtasks)) {
    throw new Error("Local tasks support standard and Agent Swarm runs without other workflows or subtasks.");
  }

  const taskAttachments = withCanvasAttachment(input.attachments, input.canvas);
  const mismatchedHostFolder = taskAttachments.find((attachment) => (
    attachment.kind === "host_folder"
    && (executionTarget.kind !== "local" || attachment.deviceId !== executionTarget.deviceId)
  ));
  if (mismatchedHostFolder) {
    throw new Error("Host folder attachments require local execution on the device where they were picked.");
  }
  const workflowPayload = buildWorkflowPayload(draft.workflow);
  return {
    taskId: input.pendingTaskId,
    ...(input.sendAt ? { sendAt: input.sendAt } : {}),
    ...(executionTarget.kind === "local" ? { executionTarget } : {}),
    message: joinTaskMessage(draft.prompt, taskAttachments),
    ...(modes.effectiveQuickMode ? { quickMode: true } : {}),
    ...(modes.effectiveIncognitoMode ? { incognito: true } : {}),
    ...(restrictionsPayload ? { restrictions: restrictionsPayload } : {}),
    attachments: taskAttachments,
    ...(input.canvas ? { interactiveCanvasId: input.canvas.id, interactiveCanvasIntent: "update" } : {}),
    ...(typeof clientTimezone === "string" && clientTimezone.length > 0 ? { clientTimezone } : {}),
    ...(toolsPayload ? { tools: toolsPayload } : {}),
    ...(schedulePayload ? { schedule: schedulePayload } : {}),
    ...(workflowPayload ? { workflow: workflowPayload } : {}),
    ...(parametersPayload ? { parameters: parametersPayload } : {}),
    ...(input.selectedAgentId ? { agent: { id: input.selectedAgentId } } : {})
  };
}
