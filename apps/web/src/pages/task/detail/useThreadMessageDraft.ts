import { useCallback, useEffect, useMemo, useState } from "react";
import type { TaskAttachment } from "../../../lib/types";
import {
  buildTaskConversationDraftKey,
  clearStoredTaskConversationDraft,
  getTaskConversationDraft,
  readTaskConversationDrafts,
  taskConversationDraftMatches,
  updateTaskConversationDraft,
  writeTaskConversationDrafts
} from "../../../task/taskConversationDrafts";

/**
 * The message typed in a thread panel and the stored drafts it is saved to, keyed by the thread's
 * task id. Attachments are owned by the upload hook, which starts from `storedAttachments`.
 */
export function useThreadMessageDraft(taskId: string) {
  const [followUp, setFollowUp] = useState("");
  const [draftsByConversation, setDraftsByConversation] = useState(() => readTaskConversationDrafts());
  const [restoredDraftKey, setRestoredDraftKey] = useState<string | null>(null);
  const draftKey = useMemo(() => buildTaskConversationDraftKey(taskId), [taskId]);
  const currentDraft = useMemo(() => getTaskConversationDraft(draftsByConversation, draftKey), [draftKey, draftsByConversation]);

  const clearStoredDraft = useCallback(() => {
    setDraftsByConversation(clearStoredTaskConversationDraft(draftKey));
  }, [draftKey]);

  return {
    followUp,
    setFollowUp,
    draftKey,
    draftsByConversation,
    setDraftsByConversation,
    restoredDraftKey,
    setRestoredDraftKey,
    storedAttachments: currentDraft.attachments,
    clearStoredDraft
  };
}

export type ThreadMessageDraft = ReturnType<typeof useThreadMessageDraft>;

/**
 * Restores the stored draft when the thread changes, then saves the message and attachments back
 * as they change. Saving pauses while `paused` is set, such as while an earlier message is edited.
 */
export function useThreadMessageDraftSync(draft: ThreadMessageDraft, attachments: TaskAttachment[], paused = false): void {
  const { draftKey, draftsByConversation, followUp, restoredDraftKey, setDraftsByConversation, setFollowUp, setRestoredDraftKey } = draft;

  useEffect(() => {
    writeTaskConversationDrafts(draftsByConversation);
  }, [draftsByConversation]);

  useEffect(() => {
    setRestoredDraftKey(null);

    const nextDrafts = readTaskConversationDrafts();
    const nextDraft = getTaskConversationDraft(nextDrafts, draftKey);
    setDraftsByConversation(nextDrafts);
    setFollowUp(nextDraft.message);
    setRestoredDraftKey(draftKey);
  }, [draftKey]);

  useEffect(() => {
    if (restoredDraftKey !== draftKey || paused) {
      return;
    }

    setDraftsByConversation((current) => {
      const latest = readTaskConversationDrafts();
      const hasDraftContent = followUp.trim().length > 0 || attachments.length > 0;
      if (!hasDraftContent && !(draftKey in current) && !(draftKey in latest)) {
        return current;
      }

      const merged = { ...current, ...latest };
      if (taskConversationDraftMatches(getTaskConversationDraft(merged, draftKey), followUp, attachments)) {
        return current;
      }

      return updateTaskConversationDraft(merged, draftKey, (stored) => ({
        ...stored,
        message: followUp,
        attachments
      }));
    });
  }, [attachments, draftKey, followUp, paused, restoredDraftKey]);
}
