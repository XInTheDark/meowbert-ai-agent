import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import { API_CACHE_TTLS } from "../../../lib/api-cache";
import type { TaskDetail } from "../../../lib/types";
import { getEffectiveTaskStatus } from "../../../lib/utils";

async function loadThreadTaskDetail(api: ApiClient, taskId: string, forceFresh: boolean): Promise<TaskDetail> {
  const path = `/api/tasks/${taskId}`;
  const snapshot = api.cachedGet?.<TaskDetail>(path, {
    ttlMs: forceFresh ? 0 : API_CACHE_TTLS.short
  });
  return snapshot ? snapshot.promise : api.get<TaskDetail>(path);
}

export function isTaskActiveStatus(status: string | null | undefined): boolean {
  return status === "queued" || status === "starting" || status === "running";
}

export function getThreadDisplayStatus(taskDetail: TaskDetail): string {
  return getEffectiveTaskStatus({
    taskStatus: taskDetail.task.status,
    cancellationRequested: taskDetail.task.cancellation_requested,
    workflow: taskDetail.workflow
  });
}

/** The thread task shown in a conversation panel, with its active branch leaf and load state. */
export function useThreadTaskDetail(api: ApiClient, taskId: string) {
  const [taskDetail, setTaskDetail] = useState<TaskDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeLeafMessageId, setActiveLeafMessageId] = useState<string | null>(null);

  const loadTask = useCallback(async (options?: { silent?: boolean; forceFresh?: boolean }): Promise<void> => {
    if (!options?.silent) {
      setIsLoading(true);
    }

    try {
      const nextTaskDetail = await loadThreadTaskDetail(api, taskId, Boolean(options?.forceFresh));
      setTaskDetail(nextTaskDetail);
      setActiveLeafMessageId(nextTaskDetail.active_leaf_message_id ?? null);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setTaskDetail(null);
    } finally {
      if (!options?.silent) {
        setIsLoading(false);
      }
    }
  }, [api, taskId]);

  const loadTaskSnapshot = useCallback(async (): Promise<void> => {
    await loadTask({ silent: true, forceFresh: true });
  }, [loadTask]);

  /** Marks the thread as stopping right away, before the next load confirms it. */
  const markCancellationRequested = useCallback(() => {
    setTaskDetail((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        task: {
          ...current.task,
          cancellation_requested: true
        }
      };
    });
  }, []);

  return {
    taskDetail,
    setTaskDetail,
    isLoading,
    error,
    setError,
    activeLeafMessageId,
    setActiveLeafMessageId,
    loadTask,
    loadTaskSnapshot,
    markCancellationRequested
  };
}

export type ThreadTaskDetailState = ReturnType<typeof useThreadTaskDetail>;
