import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceMember } from "../../../lib/types";
import { retainRecordKeys } from "./retainRecordKeys";

/** The member list each workspace row can expand to show, loaded the first time it is expanded. */
export function useWorkspaceMembersLists(api: ApiClient) {
  const [workspaceMembersById, setWorkspaceMembersById] = useState<Record<string, WorkspaceMember[]>>({});
  const [workspaceMembersErrorById, setWorkspaceMembersErrorById] = useState<Record<string, string>>({});
  const [workspaceMembersLoadingById, setWorkspaceMembersLoadingById] = useState<Record<string, boolean>>({});
  const [expandedWorkspaceIds, setExpandedWorkspaceIds] = useState<Record<string, boolean>>({});

  const loadWorkspaceMembers = useCallback(async (workspaceId: string): Promise<void> => {
    setWorkspaceMembersLoadingById((current) => ({ ...current, [workspaceId]: true }));
    setWorkspaceMembersErrorById((current) => {
      const next = { ...current };
      delete next[workspaceId];
      return next;
    });
    try {
      const response = await api.get<{ items: WorkspaceMember[] }>(`/api/workspaces/${workspaceId}/members`);
      setWorkspaceMembersById((current) => ({ ...current, [workspaceId]: response.items }));
    } catch (err) {
      setWorkspaceMembersErrorById((current) => ({
        ...current,
        [workspaceId]: err instanceof Error ? err.message : String(err)
      }));
    } finally {
      setWorkspaceMembersLoadingById((current) => ({ ...current, [workspaceId]: false }));
    }
  }, [api]);

  const toggleMembers = useCallback(async (workspaceId: string): Promise<void> => {
    const isExpanded = expandedWorkspaceIds[workspaceId] === true;
    setExpandedWorkspaceIds((current) => ({
      ...current,
      [workspaceId]: !isExpanded
    }));

    if (!isExpanded && !workspaceMembersById[workspaceId] && !workspaceMembersLoadingById[workspaceId]) {
      await loadWorkspaceMembers(workspaceId);
    }
  }, [expandedWorkspaceIds, loadWorkspaceMembers, workspaceMembersById, workspaceMembersLoadingById]);

  /** Forgets member lists of workspaces that are no longer listed. */
  const retainWorkspaceMembers = useCallback((items: Array<{ id: string }>) => {
    setExpandedWorkspaceIds((current) => retainRecordKeys(items, current));
    setWorkspaceMembersById((current) => retainRecordKeys(items, current));
    setWorkspaceMembersErrorById((current) => retainRecordKeys(items, current));
    setWorkspaceMembersLoadingById((current) => retainRecordKeys(items, current));
  }, []);

  return {
    workspaceMembersById,
    workspaceMembersErrorById,
    workspaceMembersLoadingById,
    expandedWorkspaceIds,
    loadWorkspaceMembers,
    toggleMembers,
    retainWorkspaceMembers
  };
}
