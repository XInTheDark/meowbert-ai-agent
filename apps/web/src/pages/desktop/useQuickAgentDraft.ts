import { useCallback, useEffect, useMemo, useState } from "react";
import type { AgentSummary } from "../../components/tasks/AgentDropdown";
import type { TaskParameters, TaskToolOptions, UserProfile, WorkspaceSettings } from "../../lib/types";
import { buildDefaultTaskParameters } from "../../task/taskParameters";
import { buildDefaultTaskToolOptions } from "../../task/taskInputDrafts";
import { canSelectTaskModel } from "../../task/taskModelSelection";

const DEFAULT_TOOL_OPTIONS: TaskToolOptions = buildDefaultTaskToolOptions();
const DEFAULT_TASK_PARAMETERS: TaskParameters = buildDefaultTaskParameters();

function createPendingTaskId(): string {
  return crypto.randomUUID();
}

interface UseQuickAgentDraftInput {
  selectedEnvironmentId: string | null;
  selectedWorkspaceSettings: WorkspaceSettings | null | undefined;
  user: UserProfile | null;
  availableAgents: AgentSummary[];
  defaultAgentId: string | null;
}

/** Keeps the chosen agent when still offered, else the default agent, else the first one. */
function useQuickAgentSelection(input: UseQuickAgentDraftInput) {
  const { availableAgents, defaultAgentId, user } = input;
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);

  useEffect(() => {
    if (!canSelectTaskModel(user) || availableAgents.length === 0) {
      setSelectedAgentId(null);
      return;
    }

    setSelectedAgentId((current) => {
      if (current && availableAgents.some((agent) => agent.id === current)) {
        return current;
      }

      if (typeof defaultAgentId === "string" && availableAgents.some((agent) => agent.id === defaultAgentId)) {
        return defaultAgentId;
      }

      return availableAgents[0]?.id ?? null;
    });
  }, [availableAgents, defaultAgentId, user]);

  return { selectedAgentId, setSelectedAgentId };
}

/**
 * The task being composed: its prompt, tools, parameters and agent, and the id it will be created
 * with, which also names the folder its uploads go to. Switching project starts a fresh draft.
 */
export function useQuickAgentDraft(input: UseQuickAgentDraftInput) {
  const { selectedEnvironmentId, selectedWorkspaceSettings } = input;
  const [pendingTaskId, setPendingTaskId] = useState<string>(() => createPendingTaskId());
  const [prompt, setPrompt] = useState("");
  const [toolOptions, setToolOptions] = useState<TaskToolOptions>(DEFAULT_TOOL_OPTIONS);
  const [taskParameters, setTaskParameters] = useState<TaskParameters>(DEFAULT_TASK_PARAMETERS);

  useEffect(() => {
    setPendingTaskId(createPendingTaskId());
  }, [selectedEnvironmentId]);

  const { selectedAgentId, setSelectedAgentId } = useQuickAgentSelection(input);
  const workspaceMemoryEnabled = selectedWorkspaceSettings?.memoryEnabled === true;
  const toolDefaults = useMemo(
    () => ({ memorySearch: workspaceMemoryEnabled, defaultToolset: selectedWorkspaceSettings?.defaultToolset ?? null }),
    [selectedWorkspaceSettings?.defaultToolset, workspaceMemoryEnabled]
  );
  const resolvedToolOptions = useMemo(
    () => ({
      ...toolOptions,
      memorySearch: workspaceMemoryEnabled ? toolOptions.memorySearch : false
    }),
    [workspaceMemoryEnabled, toolOptions]
  );
  const taskInputUploadPath = selectedEnvironmentId ? `.meowbert/task-runs/${pendingTaskId}/inputs` : null;

  useEffect(() => {
    setToolOptions(buildDefaultTaskToolOptions(toolDefaults));
    setTaskParameters(buildDefaultTaskParameters());
  }, [selectedEnvironmentId, toolDefaults]);

  /** Clears the draft after it was sent; the next task gets a new id. */
  const resetDraft = useCallback(() => {
    setPrompt("");
    setToolOptions(buildDefaultTaskToolOptions(toolDefaults));
    setTaskParameters(buildDefaultTaskParameters());
    setPendingTaskId(createPendingTaskId());
  }, [toolDefaults]);

  return {
    pendingTaskId,
    taskInputUploadPath,
    prompt,
    setPrompt,
    toolOptions: resolvedToolOptions,
    setToolOptions,
    toolDefaults,
    workspaceMemoryEnabled,
    taskParameters,
    setTaskParameters,
    selectedAgentId,
    setSelectedAgentId,
    resetDraft
  };
}

export type QuickAgentDraft = ReturnType<typeof useQuickAgentDraft>;
