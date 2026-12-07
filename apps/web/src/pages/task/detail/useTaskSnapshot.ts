import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import { selectPreferredContextUsage } from "@meowbert/shared/context-usage";
import type { ApiClient } from "../../../lib/api";
import { API_CACHE_TTLS } from "../../../lib/api-cache";
import type { TaskDetail } from "../../../lib/types";

/** Takes the new snapshot but keeps whichever context usage reading is preferred over the two. */
function mergeTaskDetail(current: TaskDetail | null, next: TaskDetail): TaskDetail {
  if (!current) {
    return next;
  }

  return {
    ...next,
    latest_context_usage: selectPreferredContextUsage(
      current.latest_context_usage ?? null,
      next.latest_context_usage ?? null
    )
  };
}

/**
 * The task's detail snapshot. A load shows the cached copy at once, then the server's answer; answers for
 * an older request or another task are dropped.
 */
export function useTaskSnapshot(input: { api: ApiClient; taskId: string; activeTaskIdRef: MutableRefObject<string> }) {
  const { api, taskId, activeTaskIdRef } = input;
  const [taskDetail, setTaskDetail] = useState<TaskDetail | null>(null);
  const [isTaskLoading, setIsTaskLoading] = useState(true);
  const [taskLoadError, setTaskLoadError] = useState<string | null>(null);
  const [activeLeafMessageId, setActiveLeafMessageId] = useState<string | null>(null);
  const taskSnapshotRequestIdRef = useRef(0);

  useEffect(() => {
    taskSnapshotRequestIdRef.current += 1;
  }, [taskId]);

  const loadTaskSnapshot = useCallback(async (options?: { forceFresh?: boolean }) => {
    if (!taskId) {
      return;
    }

    const taskSnapshotPath = `/api/tasks/${taskId}?messageDetail=none`;
    const requestId = taskSnapshotRequestIdRef.current + 1;
    taskSnapshotRequestIdRef.current = requestId;
    const isCurrent = () => taskSnapshotRequestIdRef.current === requestId && activeTaskIdRef.current === taskId;
    const applySnapshot = (snapshotDetail: TaskDetail) => {
      setTaskDetail((current) => mergeTaskDetail(current, snapshotDetail));
      setActiveLeafMessageId(snapshotDetail.active_leaf_message_id ?? null);
      setIsTaskLoading(false);
    };
    setTaskLoadError(null);
    try {
      if (options?.forceFresh) {
        api.invalidateGet?.({ path: taskSnapshotPath });
      }
      const snapshot = options?.forceFresh
        ? null
        : api.cachedGet?.<TaskDetail>(taskSnapshotPath, {
            ttlMs: API_CACHE_TTLS.taskDetail
          });
      const cachedTaskDetail = snapshot?.data ?? null;
      if (cachedTaskDetail && isCurrent()) {
        applySnapshot(cachedTaskDetail);
      }

      const taskResponse = snapshot
        ? await snapshot.promise
        : await api.get<TaskDetail>(taskSnapshotPath);
      if (!isCurrent()) {
        return;
      }
      api.primeGet?.(taskSnapshotPath, taskResponse);
      applySnapshot(taskResponse);
    } catch (err) {
      if (!isCurrent()) {
        return;
      }
      console.error(err);
      setTaskLoadError(err instanceof Error ? err.message : String(err));
      setIsTaskLoading(false);
    }
  }, [activeTaskIdRef, api, taskId]);

  return {
    taskDetail,
    setTaskDetail,
    isTaskLoading,
    setIsTaskLoading,
    taskLoadError,
    setTaskLoadError,
    activeLeafMessageId,
    setActiveLeafMessageId,
    loadTaskSnapshot
  };
}
