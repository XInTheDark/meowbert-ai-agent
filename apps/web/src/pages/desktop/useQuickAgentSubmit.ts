import { useState } from "react";
import type { DesktopActiveContext, PlatformAdapter } from "../../desktop/platform";
import type { ApiClient } from "../../lib/api";
import type { TaskAttachment, TaskToolOptions } from "../../lib/types";
import { joinTaskMessage } from "../../lib/utils";
import { buildCreateTaskParametersPayload, buildCreateTaskSchedulePayload } from "../../task/taskParameters";
import type { QuickAgentDraft } from "./useQuickAgentDraft";

function buildToolsPayload(toolOptions: TaskToolOptions, workspaceMemoryEnabled: boolean, isDesktop: boolean): Record<string, unknown> {
  const toolsPayload: Record<string, unknown> = {};
  if (toolOptions.webSearch) toolsPayload.webSearch = true;
  if (workspaceMemoryEnabled && toolOptions.memorySearch) toolsPayload.memorySearch = true;
  if (toolOptions.scheduleTask) toolsPayload.scheduleTask = true;
  if (toolOptions.subtasks) toolsPayload.subtasks = true;
  if (isDesktop && toolOptions.computerUse) toolsPayload.computerUse = true;
  if (toolOptions.enabledSkills.length > 0) toolsPayload.enabledSkills = toolOptions.enabledSkills;
  if (toolOptions.enabledSources.length > 0) toolsPayload.enabledSources = toolOptions.enabledSources;
  return toolsPayload;
}

function buildCreateTaskBody(draft: QuickAgentDraft, attachments: TaskAttachment[], isDesktop: boolean): Record<string, unknown> {
  const toolsPayload = buildToolsPayload(draft.toolOptions, draft.workspaceMemoryEnabled, isDesktop);
  const clientTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const schedulePayload = buildCreateTaskSchedulePayload(draft.taskParameters);
  const parametersPayload = buildCreateTaskParametersPayload(draft.taskParameters);

  return {
    taskId: draft.pendingTaskId,
    message: joinTaskMessage(draft.prompt, attachments),
    attachments,
    ...(typeof clientTimezone === "string" && clientTimezone.length > 0 ? { clientTimezone } : {}),
    ...(Object.keys(toolsPayload).length > 0 ? { tools: toolsPayload } : {}),
    ...(schedulePayload ? { schedule: schedulePayload } : {}),
    ...(parametersPayload ? { parameters: parametersPayload } : {}),
    ...(draft.selectedAgentId ? { agent: { id: draft.selectedAgentId } } : {})
  };
}

interface UseQuickAgentSubmitInput {
  api: ApiClient | null;
  platform: PlatformAdapter;
  isDesktop: boolean;
  isRuntimeRefreshing?: boolean;
  workspaceId: string | null;
  environmentId: string | null;
  draft: QuickAgentDraft;
  attachments: TaskAttachment[];
  clearAttachments: () => void;
  saveActiveContext: (context: DesktopActiveContext) => Promise<void>;
  setError: (error: string | null) => void;
}

/** Creates the task, remembers where it was created, then opens it in the main window and closes Quick Agent. */
export function useQuickAgentSubmit(input: UseQuickAgentSubmitInput) {
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submitTask(): Promise<void> {
    const { api, attachments, draft, environmentId, platform, setError, workspaceId } = input;
    if (input.isRuntimeRefreshing || !api || !workspaceId || !environmentId || (!draft.prompt.trim() && attachments.length === 0)) {
      return;
    }

    setError(null);
    setIsSubmitting(true);

    try {
      const created = await api.post<{ taskId: string }>(
        `/api/projects/${environmentId}/tasks`,
        buildCreateTaskBody(draft, attachments, input.isDesktop)
      );
      await input.saveActiveContext({ workspaceId, environmentId });
      draft.resetDraft();
      input.clearAttachments();
      await platform.focusMainWindow(`/app/${workspaceId}/projects/${environmentId}/tasks/${created.taskId}`);
      await platform.closeQuickAgent();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setIsSubmitting(false);
      return;
    }

    setIsSubmitting(false);
  }

  return { isSubmitting, submitTask };
}
