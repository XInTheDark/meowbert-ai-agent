import { useCallback, useMemo, useState } from "react";
import type { TaskDetail, TaskToolOptions } from "../../../lib/types";
import { getTaskInputDraftForProject, normalizeToolOptions, type TaskInputDraft } from "../../../task/taskInputDrafts";
import { readLatestTaskMessageSetup, readTaskMessageSetup } from "../../../task/taskMessageSetup";

interface SetupChanges {
  key: string;
  toolOptions?: TaskToolOptions;
  agentId?: string | null;
}

/**
 * A follow-up starts from the task's own latest message, so every device offers what the task last ran with.
 * Changes made here last until a new message is sent.
 */
export function useTaskSetupChanges(input: {
  taskId: string;
  taskDetail: TaskDetail | null;
  taskProjectId: string | null;
  workspaceMemoryEnabled: boolean;
  draftsByProject: Record<string, TaskInputDraft>;
  draftDefaults: { memorySearch: boolean };
}) {
  const { draftDefaults, draftsByProject, taskProjectId, workspaceMemoryEnabled } = input;
  const latestUserMessage = input.taskDetail?.latest_user_message;
  const messages = input.taskDetail?.messages;
  const latestSetup = useMemo(() => {
    if (latestUserMessage !== undefined) return latestUserMessage ? readTaskMessageSetup(latestUserMessage) : null;
    return readLatestTaskMessageSetup(messages ?? []);
  }, [latestUserMessage, messages]);
  const setupKey = `${input.taskId}:${latestSetup?.messageId ?? ""}`;
  const [changes, setChanges] = useState<SetupChanges>({ key: setupKey });
  const currentChanges = changes.key === setupKey ? changes : { key: setupKey };

  const toolOptions = useMemo<TaskToolOptions>(() => {
    const options = currentChanges.toolOptions
      ?? latestSetup?.toolOptions
      ?? getTaskInputDraftForProject(draftsByProject, taskProjectId, draftDefaults).toolOptions;
    return {
      ...options,
      memorySearch: workspaceMemoryEnabled ? options.memorySearch : false
    };
  }, [currentChanges.toolOptions, draftDefaults, draftsByProject, taskProjectId, workspaceMemoryEnabled, latestSetup]);

  const handleToolOptionsChange = useCallback((next: TaskToolOptions) => {
    setChanges((current) => ({
      ...(current.key === setupKey ? current : { key: setupKey }),
      toolOptions: normalizeToolOptions(next, draftDefaults)
    }));
  }, [draftDefaults, setupKey]);

  const changeAgent = useCallback((agentId: string | null) => {
    setChanges((current) => ({ ...(current.key === setupKey ? current : { key: setupKey }), agentId }));
  }, [setupKey]);

  return { latestSetup, changedAgentId: currentChanges.agentId, toolOptions, handleToolOptionsChange, changeAgent };
}
