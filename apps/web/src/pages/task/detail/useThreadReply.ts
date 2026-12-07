import { useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { TaskAttachment, TaskToolOptions } from "../../../lib/types";
import { joinTaskMessage } from "../../../lib/utils";
import { requestTaskInterrupt, sendTaskFollowUp } from "./taskDetailMutations";
import type { ThreadTaskDetailState } from "./useThreadTaskDetail";

export interface ThreadReplyRequest {
  followUp: string;
  attachments: TaskAttachment[];
  editingMessageId: string | null;
  toolOptions: TaskToolOptions;
  selectedAgentId: string | null;
}

/**
 * Sends a reply (or an edited message) to a thread, interrupting it first while it runs, and stops
 * a running thread. Both reload the thread and ask the parent task to refresh afterwards.
 */
export function useThreadReply(input: {
  api: ApiClient;
  taskId: string;
  workspaceMemoryEnabled: boolean;
  allowComputerUse: boolean;
  isThreadActive: boolean;
  detail: ThreadTaskDetailState;
  beforeSend: () => void;
  onSent: () => void;
  onRootRefreshRequested: () => void;
}) {
  const { api, detail, taskId } = input;
  const [isBusy, setIsBusy] = useState(false);

  async function requestInterruptAndMarkThread(): Promise<void> {
    await requestTaskInterrupt(api, taskId);
    detail.markCancellationRequested();
  }

  async function sendReply(request: ThreadReplyRequest): Promise<void> {
    const message = joinTaskMessage(request.followUp, request.attachments);
    if (!message.trim()) {
      return;
    }

    setIsBusy(true);
    detail.setError(null);
    input.beforeSend();
    try {
      if (input.isThreadActive) {
        await requestInterruptAndMarkThread();
      }

      const response = await sendTaskFollowUp({
        api,
        taskId,
        followUp: request.followUp,
        attachments: request.attachments,
        editingMessageId: request.editingMessageId,
        toolOptions: request.toolOptions,
        workspaceMemoryEnabled: input.workspaceMemoryEnabled,
        allowComputerUse: input.allowComputerUse,
        selectedAgentId: request.selectedAgentId,
        allowScheduleTask: false,
        allowSubtasks: false
      });
      input.onSent();
      if (response.activeLeafMessageId) {
        detail.setActiveLeafMessageId(response.activeLeafMessageId);
      }
      await detail.loadTask({ forceFresh: true });
      input.onRootRefreshRequested();
    } catch (err) {
      detail.setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  }

  async function stopThread(): Promise<void> {
    detail.setError(null);
    try {
      await requestInterruptAndMarkThread();
      await detail.loadTask({ silent: true, forceFresh: true });
      input.onRootRefreshRequested();
    } catch (err) {
      detail.setError(err instanceof Error ? err.message : String(err));
    }
  }

  return { isBusy, sendReply, stopThread };
}
