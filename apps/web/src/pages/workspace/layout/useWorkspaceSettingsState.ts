import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceSettings } from "../../../lib/types";

/** The active workspace's settings. */
export function useWorkspaceSettingsState(api: ApiClient, activeWorkspaceId: string) {
  const [workspaceSettings, setWorkspaceSettings] = useState<WorkspaceSettings | null>(null);
  const [isWorkspaceSettingsLoading, setIsWorkspaceSettingsLoading] = useState(false);

  const refreshWorkspaceSettings = useCallback(async (): Promise<void> => {
    if (!activeWorkspaceId) {
      setWorkspaceSettings(null);
      return;
    }

    setIsWorkspaceSettingsLoading(true);
    try {
      const settings = await api.get<WorkspaceSettings>(`/api/workspaces/${activeWorkspaceId}/settings`);
      setWorkspaceSettings(settings);
      api.primeGet?.(`/api/workspaces/${activeWorkspaceId}/settings`, settings);
    } finally {
      setIsWorkspaceSettingsLoading(false);
    }
  }, [api, activeWorkspaceId]);

  return { workspaceSettings, setWorkspaceSettings, isWorkspaceSettingsLoading, refreshWorkspaceSettings };
}
