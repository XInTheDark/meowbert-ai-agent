import { useCallback, useEffect, useState } from "react";
import { normalizeWorkspaceIconKey } from "@meowbert/shared/workspace-icons";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceInviteSummary } from "../../../lib/types";
import type { WorkspaceInviteListResponse, WorkspaceListItem, WorkspaceListResponse } from "./workspaceManageTypes";

function normalizeWorkspaceItem(workspace: WorkspaceListItem): WorkspaceListItem {
  return {
    ...workspace,
    iconKey: normalizeWorkspaceIconKey(workspace.iconKey),
    projectCount: workspace.projectCount ?? workspace.environmentCount ?? 0
  };
}

/**
 * The user's workspaces, loaded together with their pending invites. Each load hands the invites
 * to `onInvitesLoaded` and the raw workspace items to `onWorkspacesLoaded`, so per-item state can
 * drop entries that went away.
 */
export function useWorkspaceList(input: {
  api: ApiClient;
  onInvitesLoaded: (invites: WorkspaceInviteSummary[]) => void;
  onWorkspacesLoaded: (workspaces: WorkspaceListItem[]) => void;
}) {
  const { api, onInvitesLoaded, onWorkspacesLoaded } = input;
  const [workspaces, setWorkspaces] = useState<WorkspaceListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWorkspaceData = useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const [workspaceResponse, inviteResponse] = await Promise.all([
        api.get<WorkspaceListResponse>("/api/workspaces"),
        api.get<WorkspaceInviteListResponse>("/api/workspace-invites")
      ]);
      setWorkspaces(workspaceResponse.items.map((workspace) => normalizeWorkspaceItem(workspace)));
      onInvitesLoaded(inviteResponse.items);
      onWorkspacesLoaded(workspaceResponse.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workspaces");
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  return { workspaces, loading, error, setError, loadWorkspaceData };
}
