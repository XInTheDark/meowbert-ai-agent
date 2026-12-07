import { useEffect, useRef, useState } from "react";

/** A counter bumped when the task turns `succeeded`, so the conversation reloads with the final messages. */
export function useConversationRefreshVersion(taskId: string, taskStatus: string | null): number {
  const [conversationRefreshVersion, setConversationRefreshVersion] = useState(0);
  const previousTaskStatusRef = useRef<string | null>(null);

  useEffect(() => {
    previousTaskStatusRef.current = null;
  }, [taskId]);

  useEffect(() => {
    if (!taskStatus) {
      return;
    }

    const previousStatus = previousTaskStatusRef.current;
    previousTaskStatusRef.current = taskStatus;
    if (previousStatus && previousStatus !== "succeeded" && taskStatus === "succeeded") {
      setConversationRefreshVersion((current) => current + 1);
    }
  }, [taskStatus]);

  return conversationRefreshVersion;
}
