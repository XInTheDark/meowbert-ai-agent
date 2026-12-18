import { useCallback, useEffect, useRef } from "react";
import type { ApiClient } from "../../../lib/api";
import { useLatestValueRef } from "../../../hooks/useLatestValueRef";
import { useTaskSnapshot } from "./useTaskSnapshot";
import { useTaskArtifacts } from "./useTaskArtifacts";
import { useTaskInlineFileTicket } from "./useTaskInlineFileTicket";
import { useConversationRefreshVersion } from "./useConversationRefreshVersion";
import type { TaskDetail } from "../../../lib/types";
import { useVisibleInterval } from "../../../hooks/useVisibleInterval";

function useLocalTaskPolling(task: TaskDetail["task"] | undefined, refresh: () => Promise<void>): void {
  const waiting = task?.status === "queued" && task.execution_target?.kind === "local";
  useVisibleInterval(refresh, waiting ? 5_000 : null);
}

type UseTaskDetailDataOptions = {
  api: ApiClient;
  token: string | null;
  taskId: string;
  onTaskReset: () => void;
};

export function useTaskDetailData(options: UseTaskDetailDataOptions) {
  const { api, token, taskId, onTaskReset } = options;
  const activeTaskIdRef = useLatestValueRef(taskId);
  const snapshot = useTaskSnapshot({ api, taskId, activeTaskIdRef });
  const { loadTaskSnapshot } = snapshot;
  const loadFreshTaskSnapshot = useCallback(() => loadTaskSnapshot({ forceFresh: true }), [loadTaskSnapshot]);
  useLocalTaskPolling(snapshot.taskDetail?.task, loadFreshTaskSnapshot);
  const { artifacts, artifactCanvases, loadArtifacts, clearArtifacts } = useTaskArtifacts({ api, taskId, activeTaskIdRef });

  const loadTask = useCallback(async (input?: { includeArtifacts?: boolean }) => {
    const snapshotPromise = loadTaskSnapshot();
    if (input?.includeArtifacts === false) {
      await snapshotPromise;
      return;
    }

    await Promise.allSettled([snapshotPromise, loadArtifacts()]);
  }, [loadArtifacts, loadTaskSnapshot]);

  const inlineFileTicket = useTaskInlineFileTicket({ taskId, token, activeTaskIdRef });

  const { setTaskDetail, setIsTaskLoading, setTaskLoadError, setActiveLeafMessageId } = snapshot;
  const shownTaskIdRef = useRef<string | null>(null);
  // A new task starts from an empty page and loads its snapshot and artifacts together. The same task
  // shown again (a desktop tab coming back into view runs its effects again) refreshes in place.
  useEffect(() => {
    if (shownTaskIdRef.current !== taskId) {
      shownTaskIdRef.current = taskId;
      setTaskDetail(null);
      setIsTaskLoading(true);
      setTaskLoadError(null);
      clearArtifacts();
      setActiveLeafMessageId(null);
      onTaskReset();
    }
    void loadTask({ includeArtifacts: true });
  }, [taskId, clearArtifacts, loadTask, onTaskReset, setActiveLeafMessageId, setIsTaskLoading, setTaskDetail, setTaskLoadError]);

  const conversationRefreshVersion = useConversationRefreshVersion(taskId, snapshot.taskDetail?.task.status ?? null);

  return {
    taskDetail: snapshot.taskDetail,
    setTaskDetail,
    isTaskLoading: snapshot.isTaskLoading,
    setIsTaskLoading,
    taskLoadError: snapshot.taskLoadError,
    setTaskLoadError,
    conversationRefreshVersion,
    artifacts,
    artifactCanvases,
    loadArtifacts,
    loadTask,
    loadFreshTaskSnapshot,
    inlineFileTicket,
    activeLeafMessageId: snapshot.activeLeafMessageId,
    setActiveLeafMessageId
  };
}
