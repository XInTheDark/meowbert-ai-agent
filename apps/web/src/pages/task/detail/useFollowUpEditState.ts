import { useCallback, useEffect, useState } from "react";
import type { TaskMessage } from "../../../lib/types";
import { getTaskMessageAgentId } from "../../../task/taskModelSelection";

/** The follow-up being typed, and the earlier message being edited instead, if any, with that message's agent. */
export function useFollowUpEditState(taskId: string) {
  const [followUp, setFollowUp] = useState("");
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);

  const beginEditMessage = useCallback((message: TaskMessage) => {
    setEditingAgentId(getTaskMessageAgentId(message));
    setEditingMessageId(message.id);
  }, []);

  useEffect(() => setEditingMessageId(null), [taskId]);

  return { followUp, setFollowUp, editingMessageId, setEditingMessageId, editingAgentId, setEditingAgentId, beginEditMessage };
}
