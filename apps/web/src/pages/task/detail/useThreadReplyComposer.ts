import { useEffect, useState } from "react";
import type { TaskAttachment, TaskMessage, TaskToolOptions } from "../../../lib/types";
import { getMessageText } from "../../../lib/utils";
import { getTaskConversationDraft, readTaskConversationDrafts } from "../../../task/taskConversationDrafts";
import { getTaskMessageAgentId } from "../../../task/taskModelSelection";
import type { ThreadMessageDraft } from "./useThreadMessageDraft";

/**
 * Tools and agent for the next reply in a thread, and editing an earlier message. While a message
 * is being edited, the agent picker shows and changes that message's agent; cancelling the edit
 * brings back the unsent draft.
 */
export function useThreadReplyComposer(input: {
  taskId: string;
  initialToolOptions: TaskToolOptions;
  defaultSelectedAgentId: string | null;
  threadAgentId: string | null | undefined;
  draft: ThreadMessageDraft;
  clearAttachments: () => void;
  setAttachments: (attachments: TaskAttachment[]) => void;
}) {
  const { draft } = input;
  const [toolOptions, setToolOptions] = useState<TaskToolOptions>(input.initialToolOptions);
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(input.defaultSelectedAgentId);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);

  useEffect(() => {
    setToolOptions(input.initialToolOptions);
    setSelectedAgentId(input.threadAgentId ?? input.defaultSelectedAgentId);
  }, [input.defaultSelectedAgentId, input.taskId, input.threadAgentId]);

  function beginEditMessage(message: TaskMessage): void {
    setEditingAgentId(getTaskMessageAgentId(message));
    setEditingMessageId(message.id);
    draft.setFollowUp(getMessageText(message));
    input.clearAttachments();
  }

  function cancelEditMessage(): void {
    const stored = getTaskConversationDraft(readTaskConversationDrafts(), draft.draftKey);
    setEditingMessageId(null);
    draft.setFollowUp(stored.message);
    input.setAttachments(stored.attachments);
  }

  function handleAgentChange(agentId: string | null): void {
    if (editingMessageId) {
      setEditingAgentId(agentId);
    } else {
      setSelectedAgentId(agentId);
    }
  }

  return {
    toolOptions,
    setToolOptions,
    effectiveSelectedAgentId: editingMessageId ? editingAgentId : selectedAgentId,
    handleAgentChange,
    editingMessageId,
    setEditingMessageId,
    beginEditMessage,
    cancelEditMessage
  };
}
