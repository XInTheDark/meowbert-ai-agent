import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { Environment } from "../../../lib/types";
import { sortEnvironments } from "./projectListOrder";

/** The active workspace's projects, newest first. */
export function useWorkspaceProjects(api: ApiClient, activeWorkspaceId: string, setNavError: (error: string | null) => void) {
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [isEnvironmentsLoading, setIsEnvironmentsLoading] = useState(false);
  // Which workspace the current project list belongs to. Right after a workspace switch the list is still the
  // previous workspace's, so it must not be treated as loaded (or the active project looks missing).
  const [environmentsWorkspaceId, setEnvironmentsWorkspaceId] = useState<string | null>(null);
  const hasLoadedEnvironments = environmentsWorkspaceId === activeWorkspaceId;

  const refreshEnvironments = useCallback(async (): Promise<void> => {
    if (!activeWorkspaceId) {
      setEnvironments([]);
      setEnvironmentsWorkspaceId(null);
      return;
    }

    setNavError(null);
    setIsEnvironmentsLoading(true);
    try {
      const response = await api.get<{ items: Environment[] }>(`/api/workspaces/${activeWorkspaceId}/projects`);
      const sorted = sortEnvironments(response.items);
      setEnvironments(sorted);
      api.primeGet?.(`/api/workspaces/${activeWorkspaceId}/projects`, { items: sorted });
    } finally {
      setIsEnvironmentsLoading(false);
      setEnvironmentsWorkspaceId(activeWorkspaceId);
    }
  }, [api, activeWorkspaceId, setNavError]);

  return {
    environments,
    setEnvironments,
    isEnvironmentsLoading,
    setEnvironmentsWorkspaceId,
    hasLoadedEnvironments,
    refreshEnvironments
  };
}
