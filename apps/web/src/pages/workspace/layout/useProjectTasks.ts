import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { TaskSummary } from "../../../lib/types";

/** The active project's tasks. */
export function useProjectTasks(api: ApiClient, activeEnvironmentId: string | null, setNavError: (error: string | null) => void) {
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [isTasksLoading, setIsTasksLoading] = useState(false);

  const refreshTasks = useCallback(async (): Promise<void> => {
    if (!activeEnvironmentId) {
      setTasks([]);
      return;
    }

    setNavError(null);
    setIsTasksLoading(true);
    try {
      const response = await api.get<{ items: TaskSummary[] }>(`/api/projects/${activeEnvironmentId}/tasks`);
      setTasks(response.items);
      api.primeGet?.(`/api/projects/${activeEnvironmentId}/tasks`, response);
    } finally {
      setIsTasksLoading(false);
    }
  }, [api, activeEnvironmentId, setNavError]);

  const clearTasks = useCallback(() => setTasks([]), []);

  return { tasks, isTasksLoading, refreshTasks, clearTasks };
}

/** Loads the tasks whenever the active project changes; with no project open the list is empty. */
export function useLoadProjectTasks(
  activeEnvironmentId: string | null,
  projectTasks: ReturnType<typeof useProjectTasks>,
  setNavError: (error: string | null) => void
): void {
  const { refreshTasks, clearTasks } = projectTasks;
  useEffect(() => {
    if (!activeEnvironmentId) {
      clearTasks();
      return;
    }

    refreshTasks().catch((error) => {
      setNavError(error instanceof Error ? error.message : String(error));
    });
  }, [activeEnvironmentId, clearTasks, refreshTasks, setNavError]);
}
