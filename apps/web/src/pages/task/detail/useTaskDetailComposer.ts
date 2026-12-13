import { useCallback, useEffect, useMemo, useState } from "react";
import { normalizeAgentSwarmSettings } from "@meowbert/shared/agent-swarm-config";
import type { ApiClient } from "../../../lib/api";
import type {
  TaskDetail,
  TaskParameters,
  TaskWorkflowComposerConfig,
  UserProfile
} from "../../../lib/types";
import { useFileUpload } from "../../../hooks/useFileUpload";
import { buildTaskParametersFromTask } from "../../../task/taskParameters";
import {
  buildTaskInputAttachmentPath,
  buildTaskInputsDestinationPath
} from "../../../task/taskFileDestinations";
import {
  readCurrentTaskConversationDraft,
  useTaskConversationDraftPersistence
} from "./useTaskConversationDraftPersistence";
import { useFollowUpEditState } from "./useFollowUpEditState";
import { useTaskSetupChanges } from "./useTaskSetupChanges";
import { useComposerAgentSelection } from "./useComposerAgentSelection";
import { readTaskInputDrafts, writeTaskInputDrafts, type TaskInputDraft } from "../../../task/taskInputDrafts";

/** The composer drafts saved per project in local storage, written back whenever they change. */
function useProjectInputDrafts(workspaceMemoryEnabled: boolean) {
  const [draftsByProject, setDraftsByProject] = useState<Record<string, TaskInputDraft>>(() => readTaskInputDrafts());
  const draftDefaults = useMemo(() => ({ memorySearch: workspaceMemoryEnabled }), [workspaceMemoryEnabled]);
  useEffect(() => writeTaskInputDrafts(draftsByProject), [draftsByProject]);
  return { draftsByProject, setDraftsByProject, draftDefaults };
}

interface AgentSummary {
  id: string;
}

export function buildWorkflowComposerConfigFromTaskDetail(
  taskDetail: TaskDetail | null
): TaskWorkflowComposerConfig {
  const workflow = taskDetail?.workflow;
  const taskType = taskDetail?.task.task_type;

  if (workflow?.type === "long_horizon") {
    const reviewMode = workflow.config?.reviewMode;
    const researchMode = workflow.config?.researchMode;
    return {
      type: reviewMode === "quality_control"
        ? "quality_control"
        : researchMode === "deep_research"
          ? "deep_research"
          : "long_horizon",
      tokenBudget: typeof workflow.config?.tokenBudget === "number" ? workflow.config.tokenBudget : null,
      timeBudgetMinutes: typeof workflow.config?.timeBudgetMinutes === "number" ? workflow.config.timeBudgetMinutes : null,
      enableReviewPhase: workflow.config?.enableReviewPhase !== false
    };
  }

  if (workflow?.type === "agent_swarm") {
    const settings = normalizeAgentSwarmSettings(workflow.config);
    return {
      type: "agent_swarm",
      routerId: settings.routerId,
      spawnEffort: settings.spawnEffort,
      budgetsEnabled: settings.budgetsEnabled,
      tokenBudget: settings.tokenBudget,
      timeBudgetMinutes: settings.timeBudgetMinutes,
      advanced: settings.advanced
    };
  }

  return {
    type: taskType === "long_horizon" || taskType === "agent_swarm" ? taskType : "standard",
    tokenBudget: null,
    timeBudgetMinutes: null,
    enableReviewPhase: true
  };
}

interface UseTaskDetailComposerInput {
  api: ApiClient;
  taskId: string;
  taskProjectId: string | null;
  taskRootPath: string | null;
  taskDetail: TaskDetail | null;
  workspaceMemoryEnabled: boolean;
  user: UserProfile | null;
  availableAgents: AgentSummary[];
  defaultAgentId: string | null;
}

function useTaskComposerDraftState(input: UseTaskDetailComposerInput) {
  const initialDraft = useMemo(() => readCurrentTaskConversationDraft(input.taskId), [input.taskId]);
  const editing = useFollowUpEditState(input.taskId);
  const drafts = useProjectInputDrafts(input.workspaceMemoryEnabled);
  const setup = useTaskSetupChanges({
    taskId: input.taskId,
    taskDetail: input.taskDetail,
    taskProjectId: input.taskProjectId,
    workspaceMemoryEnabled: input.workspaceMemoryEnabled,
    draftsByProject: drafts.draftsByProject,
    draftDefaults: drafts.draftDefaults
  });
  const taskParameters = useMemo<TaskParameters>(() => buildTaskParametersFromTask({
    taskType: input.taskDetail?.task.task_type,
    maxStepsOverride: input.taskDetail?.task.max_steps_override ?? null,
    timeLimitSeconds: input.taskDetail?.task.time_limit_seconds ?? null,
    allowWaiting: input.taskDetail?.task.allow_waiting,
    schedule: input.taskDetail?.task.schedule ?? null,
    harness: input.taskDetail?.harness ?? null
  }), [
    input.taskDetail?.harness,
    input.taskDetail?.task.allow_waiting,
    input.taskDetail?.task.max_steps_override,
    input.taskDetail?.task.schedule,
    input.taskDetail?.task.task_type,
    input.taskDetail?.task.time_limit_seconds
  ]);
  const workflowConfig = useMemo<TaskWorkflowComposerConfig>(
    () => buildWorkflowComposerConfigFromTaskDetail(input.taskDetail),
    [input.taskDetail?.task.task_type, input.taskDetail?.workflow]
  );
  const agents = useComposerAgentSelection({
    taskId: input.taskId,
    taskDetail: input.taskDetail,
    taskProjectId: input.taskProjectId,
    user: input.user,
    availableAgents: input.availableAgents,
    defaultAgentId: input.defaultAgentId,
    editingMessageId: editing.editingMessageId,
    editingAgentId: editing.editingAgentId,
    setEditingAgentId: editing.setEditingAgentId,
    latestSetup: setup.latestSetup,
    changedAgentId: setup.changedAgentId,
    changeAgent: setup.changeAgent,
    draftsByProject: drafts.draftsByProject,
    setDraftsByProject: drafts.setDraftsByProject,
    draftDefaults: drafts.draftDefaults
  });

  return {
    initialDraft,
    followUp: editing.followUp,
    setFollowUp: editing.setFollowUp,
    editingMessageId: editing.editingMessageId,
    setEditingMessageId: editing.setEditingMessageId,
    beginEditMessage: editing.beginEditMessage,
    draftsByProject: drafts.draftsByProject,
    setDraftsByProject: drafts.setDraftsByProject,
    draftDefaults: drafts.draftDefaults,
    toolOptions: setup.toolOptions,
    latestSetup: setup.latestSetup,
    taskParameters,
    workflowConfig,
    selectedAgentId: agents.selectedAgentId,
    selectedMasterTaskAgentId: agents.selectedMasterTaskAgentId,
    handleToolOptionsChange: setup.handleToolOptionsChange,
    handleAgentChange: agents.handleAgentChange,
    handleMasterTaskAgentChange: agents.handleMasterTaskAgentChange
  };
}

export function useTaskDetailComposer(input: UseTaskDetailComposerInput) {
  const draft = useTaskComposerDraftState(input);
  const uploadPath = useMemo(() => buildTaskInputsDestinationPath(input.taskRootPath), [input.taskRootPath]);
  const toAttachmentPath = useCallback((uploaded: { relativePath: string; name: string }) => (
    buildTaskInputAttachmentPath(uploadPath, uploaded.relativePath, uploaded.name)
  ), [uploadPath]);
  const uploads = useFileUpload(input.api, input.taskProjectId, {
    destinationPath: uploadPath,
    createDirectories: true,
    toAttachmentPath,
    initialAttachments: draft.initialDraft.attachments
  });
  const persistence = useTaskConversationDraftPersistence({
    taskId: input.taskId,
    followUp: draft.followUp,
    setFollowUp: draft.setFollowUp,
    attachments: uploads.attachments,
    editingMessageId: draft.editingMessageId
  });
  const cancelEditMessage = useCallback(() => {
    const saved = readCurrentTaskConversationDraft(input.taskId);
    draft.setEditingMessageId(null);
    draft.setFollowUp(saved.message);
    uploads.setAttachments(saved.attachments);
  }, [input.taskId, draft.setEditingMessageId, draft.setFollowUp, uploads.setAttachments]);
  return { ...draft, ...uploads, ...persistence, cancelEditMessage, uploadPath, toAttachmentPath };
}

export type TaskDetailComposer = ReturnType<typeof useTaskDetailComposer>;
