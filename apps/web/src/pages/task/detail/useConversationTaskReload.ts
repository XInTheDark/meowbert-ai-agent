import { useEffect, useRef, useState } from "react";
import type { ConversationPageLoader } from "./useConversationPageLoader";

interface UseConversationTaskReloadInput {
  taskId: string;
  activeLeafMessageId?: string | null;
  refreshVersion?: number;
  loader: ConversationPageLoader;
  /** Clears everything the previous task left in the conversation view. */
  resetConversationView: () => void;
}

/**
 * Loads the conversation from scratch when the task changes, and reloads the window in place when
 * the active branch leaf or the refresh version changes once that first load has finished.
 */
export function useConversationTaskReload(input: UseConversationTaskReloadInput) {
  const { activeLeafMessageId, loader, refreshVersion, resetConversationView, taskId } = input;
  const { loadConversationPage, loadedTaskIdRef, resetLoadedTask } = loader;
  const requestedActiveLeafMessageIdRef = useRef<string | null>(null);
  const refreshVersionRef = useRef(refreshVersion ?? 0);
  const resetLoadInFlightRef = useRef(false);
  const [resetLoadVersion, setResetLoadVersion] = useState(0);

  useEffect(() => {
    resetLoadedTask(taskId);
    requestedActiveLeafMessageIdRef.current = activeLeafMessageId ?? null;
    refreshVersionRef.current = refreshVersion ?? 0;
    resetLoadInFlightRef.current = true;
    resetConversationView();
    void loadConversationPage({
      activeLeafMessageId: activeLeafMessageId ?? null,
      showBootstrap: true,
      resetContentCache: true
    }).finally(() => {
      if (loadedTaskIdRef.current === taskId) {
        resetLoadInFlightRef.current = false;
        setResetLoadVersion((current) => current + 1);
      }
    });
  }, [loadConversationPage, resetConversationView, resetLoadedTask, taskId]);

  useEffect(() => {
    if (!taskId || loadedTaskIdRef.current !== taskId || resetLoadInFlightRef.current) {
      return;
    }

    const nextActiveLeafMessageId = activeLeafMessageId ?? null;
    const nextRefreshVersion = refreshVersion ?? 0;
    if (requestedActiveLeafMessageIdRef.current === nextActiveLeafMessageId
      && refreshVersionRef.current === nextRefreshVersion) {
      return;
    }
    requestedActiveLeafMessageIdRef.current = nextActiveLeafMessageId;
    refreshVersionRef.current = nextRefreshVersion;

    void loadConversationPage({
      activeLeafMessageId: nextActiveLeafMessageId,
      showBootstrap: false,
      resetContentCache: false
    });
  }, [activeLeafMessageId, loadConversationPage, refreshVersion, taskId, resetLoadVersion]);
}
