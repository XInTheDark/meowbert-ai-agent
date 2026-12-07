import { useCallback, useEffect, useMemo, useState } from "react";
import type { TaskDetail, UserProfile } from "../../../lib/types";
import { getTaskInputDraftForProject, updateTaskInputDraftForProject, type TaskInputDraft } from "../../../task/taskInputDrafts";
import { canSelectTaskModel } from "../../../task/taskModelSelection";

interface AgentSummary {
  id: string;
}

interface ComposerAgentSelectionInput {
  taskId: string;
  taskDetail: TaskDetail | null;
  taskProjectId: string | null;
  user: UserProfile | null;
  availableAgents: AgentSummary[];
  defaultAgentId: string | null;
  editingMessageId: string | null;
  editingAgentId: string | null;
  setEditingAgentId: (agentId: string | null) => void;
  latestSetup: { agentId?: string | null } | null;
  changedAgentId: string | null | undefined;
  changeAgent: (agentId: string | null) => void;
  draftsByProject: Record<string, TaskInputDraft>;
  setDraftsByProject: (update: (current: Record<string, TaskInputDraft>) => Record<string, TaskInputDraft>) => void;
  draftDefaults: { memorySearch: boolean };
}

/**
 * Which agent the next message runs with. An edited message keeps its own agent and a thread keeps the
 * agent it was started with; otherwise a change made here wins, then the task's latest setup, the project
 * draft, the default agent and finally the first available one.
 */
function useSelectedAgentId(input: ComposerAgentSelectionInput, selectedThreadAgentId: string | null): string | null {
  const { availableAgents, changedAgentId, defaultAgentId, draftsByProject, editingAgentId, editingMessageId, latestSetup, taskProjectId, user } = input;
  const isThread = input.taskDetail?.task.is_thread === true;
  return useMemo(() => {
    if (!canSelectTaskModel(user)) return null;
    if (editingMessageId) return editingAgentId;
    if (availableAgents.length === 0) return null;
    if (selectedThreadAgentId && isThread && availableAgents.some((agent) => agent.id === selectedThreadAgentId)) {
      return selectedThreadAgentId;
    }
    const isAvailable = (agentId: string | null | undefined): agentId is string =>
      typeof agentId === "string" && availableAgents.some((agent) => agent.id === agentId);
    if (changedAgentId !== undefined && isAvailable(changedAgentId)) return changedAgentId;
    if (isAvailable(latestSetup?.agentId)) return latestSetup.agentId;
    const draftAgentId = getTaskInputDraftForProject(draftsByProject, taskProjectId).agentId;
    if (!latestSetup && isAvailable(draftAgentId)) return draftAgentId;
    if (defaultAgentId && availableAgents.some((agent) => agent.id === defaultAgentId)) return defaultAgentId;
    return availableAgents[0]?.id ?? null;
  }, [
    changedAgentId,
    draftsByProject,
    editingAgentId,
    editingMessageId,
    availableAgents,
    defaultAgentId,
    isThread,
    taskProjectId,
    user,
    latestSetup,
    selectedThreadAgentId
  ]);
}

/** The agent for the next message, and the agent a project Master task delegates to. */
export function useComposerAgentSelection(input: ComposerAgentSelectionInput) {
  const { availableAgents, draftDefaults, draftsByProject, editingMessageId, setDraftsByProject, setEditingAgentId, changeAgent, taskProjectId, user } = input;
  const isThread = input.taskDetail?.task.is_thread === true;
  const persistedThreadAgentId = isThread ? input.taskDetail?.task.thread_agent_id ?? null : null;
  const [selectedThreadAgentId, setSelectedThreadAgentId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedThreadAgentId(persistedThreadAgentId);
  }, [input.taskId, persistedThreadAgentId]);
  const selectedAgentId = useSelectedAgentId(input, selectedThreadAgentId);

  const isProjectMaster = input.taskDetail?.task.is_project_master === true;
  const selectedMasterTaskAgentId = useMemo(() => {
    if (!isProjectMaster || !canSelectTaskModel(user)) return null;
    const draftId = getTaskInputDraftForProject(draftsByProject, taskProjectId).masterTaskAgentId;
    return draftId && availableAgents.some((agent) => agent.id === draftId) ? draftId : null;
  }, [draftsByProject, availableAgents, isProjectMaster, taskProjectId, user]);

  const handleMasterTaskAgentChange = useCallback((agentId: string | null) => {
    setDraftsByProject((current) => updateTaskInputDraftForProject(current, taskProjectId, (draft) => ({
      ...draft,
      masterTaskAgentId: agentId
    }), draftDefaults));
  }, [draftDefaults, setDraftsByProject, taskProjectId]);

  const handleAgentChange = useCallback((agentId: string | null) => {
    if (editingMessageId) {
      setEditingAgentId(agentId);
      return;
    }
    if (isThread) {
      setSelectedThreadAgentId(agentId);
      return;
    }
    changeAgent(agentId);
  }, [changeAgent, editingMessageId, isThread, setEditingAgentId]);

  return { selectedAgentId, selectedMasterTaskAgentId, handleAgentChange, handleMasterTaskAgentChange };
}
