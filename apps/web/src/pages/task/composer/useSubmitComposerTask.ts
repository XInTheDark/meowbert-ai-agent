import { useState } from "react";
import { useNavigate } from "react-router-dom";
import type { ApiClient } from "../../../lib/api";
import { buildComposerTaskRequest, type ComposerTaskRequestInput } from "./composerTaskRequest";

interface UseSubmitComposerTaskInput {
  api: ApiClient;
  activeWorkspaceId: string | null;
  activeEnvironmentId: string | null;
  request: Omit<ComposerTaskRequestInput, "pendingTaskId" | "sendAt"> & { pendingTaskId: string | null };
  /** Clears the sent draft and resets per-task toggles once the task exists. */
  onCreated: (environmentId: string) => void;
  refreshTasks: () => Promise<void>;
}

/** Creates the task from the New Task draft, then refreshes the task list and opens the new task. */
export function useSubmitComposerTask(input: UseSubmitComposerTaskInput) {
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitTask(sendAt?: string): Promise<void> {
    const { activeEnvironmentId, api, request } = input;
    const { pendingTaskId } = request;
    if ((!request.draft.prompt.trim() && request.attachments.length === 0) || !activeEnvironmentId || !pendingTaskId) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const body = buildComposerTaskRequest({ ...request, pendingTaskId, sendAt });
      const created = await api.post<{ taskId: string }>(`/api/projects/${activeEnvironmentId}/tasks`, body);
      input.onCreated(activeEnvironmentId);
      api.invalidateGet?.({ pathPrefix: `/api/projects/${activeEnvironmentId}/tasks` });
      api.invalidateGet?.({ pathPrefix: `/api/projects/${activeEnvironmentId}/canvases` });
      await input.refreshTasks();
      const canvasQuery = request.canvas ? `?canvas=${request.canvas.id}` : "";
      navigate(`/app/${input.activeWorkspaceId}/projects/${activeEnvironmentId}/tasks/${created.taskId}${canvasQuery}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setIsSubmitting(false);
    }
  }

  return { isSubmitting, error, submitTask };
}
