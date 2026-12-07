import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import type { WorkspaceIconKey } from "@meowbert/shared/workspace-icons";
import type { ApiClient } from "../../../lib/api";
import { saveLastWorkspaceId } from "../layout/utils";
import type { WorkspaceListItem, WorkspaceManageState } from "./workspaceManageTypes";
import type { WorkspaceInviteSummary } from "../../../lib/types";
import { useWorkspaceChanges } from "./useWorkspaceChanges";
import { useWorkspaceEditing } from "./useWorkspaceEditing";
import { useWorkspaceInviteDecisions } from "./useWorkspaceInviteDecisions";
import { useWorkspaceList } from "./useWorkspaceList";
import { useWorkspaceMembersLists } from "./useWorkspaceMembersLists";
import { useWorkspaceInvites } from "./useWorkspaceInvites";

interface UseWorkspaceManageControllerInput {
  api: ApiClient;
  activeWorkspaceId: string;
  setFlash: (flash: { tone: "success" | "error"; text: string } | null) => void;
  onWorkspaceListChanged?: () => Promise<void>;
}

export interface WorkspaceManageController extends WorkspaceManageState {
  setEditName: (value: string) => void;
  setEditIconKey: (value: WorkspaceIconKey) => void;
  setEditingWorkspace: (workspace: WorkspaceListItem | null) => void;
  loadWorkspaceData: () => Promise<void>;
  loadWorkspaceMembers: (workspaceId: string) => Promise<void>;
  toggleMembers: (workspaceId: string) => Promise<void>;
  createWorkspace: (name: string, onDevice?: boolean) => Promise<void>;
  updateWorkspace: (id: string) => Promise<void>;
  deleteWorkspace: (id: string, name: string) => Promise<void>;
  leaveWorkspace: (workspace: WorkspaceListItem) => Promise<void>;
  acceptInvite: (invite: WorkspaceInviteSummary) => Promise<void>;
  rejectInvite: (invite: WorkspaceInviteSummary) => Promise<void>;
  openWorkspace: (workspaceId: string) => void;
}

export function useWorkspaceManageController(input: UseWorkspaceManageControllerInput): WorkspaceManageController {
  const navigate = useNavigate();
  const { activeWorkspaceId, api, onWorkspaceListChanged, setFlash } = input;
  const members = useWorkspaceMembersLists(api);
  const inviteState = useWorkspaceInvites(api);
  const { inviteDetailErrorsById, inviteDetailLoadingById, inviteDetailsById, invites } = inviteState;
  const list = useWorkspaceList({
    api,
    onInvitesLoaded: inviteState.applyLoadedInvites,
    onWorkspacesLoaded: members.retainWorkspaceMembers
  });
  const { error, loadWorkspaceData, loading, workspaces } = list;
  const { expandedWorkspaceIds, loadWorkspaceMembers, toggleMembers, workspaceMembersById, workspaceMembersErrorById, workspaceMembersLoadingById } = members;
  const editing = useWorkspaceEditing();
  const { editIconKey, editingId, editName, setEditIconKey, setEditingWorkspace, setEditName } = editing;

  const openWorkspace = useCallback((workspaceId: string): void => {
    saveLastWorkspaceId(workspaceId);
    navigate(`/app/${workspaceId}/projects`);
  }, [navigate]);

  const reloadWorkspaces = useCallback(async (): Promise<void> => {
    await loadWorkspaceData();
    await onWorkspaceListChanged?.();
  }, [loadWorkspaceData, onWorkspaceListChanged]);

  const { createWorkspace, deleteWorkspace, isCreating, leaveWorkspace, leavingWorkspaceId, updateWorkspace } = useWorkspaceChanges({
    api,
    activeWorkspaceId,
    workspaces,
    editing,
    setFlash,
    setError: list.setError,
    reloadWorkspaces,
    openWorkspace
  });
  const { acceptInvite, inviteDecisionId, rejectInvite } = useWorkspaceInviteDecisions({
    api,
    setFlash,
    loadWorkspaceData,
    onWorkspaceListChanged,
    openWorkspace
  });

  return useMemo(() => ({
    workspaces,
    invites,
    inviteDetailsById,
    inviteDetailErrorsById,
    inviteDetailLoadingById,
    workspaceMembersById,
    workspaceMembersErrorById,
    workspaceMembersLoadingById,
    expandedWorkspaceIds,
    loading,
    isCreating,
    error,
    editingId,
    editName,
    editIconKey,
    inviteDecisionId,
    leavingWorkspaceId,
    setEditName,
    setEditIconKey,
    setEditingWorkspace,
    loadWorkspaceData,
    loadWorkspaceMembers,
    toggleMembers,
    createWorkspace,
    updateWorkspace,
    deleteWorkspace,
    leaveWorkspace,
    acceptInvite,
    rejectInvite,
    openWorkspace
  }), [
    acceptInvite,
    createWorkspace,
    deleteWorkspace,
    editIconKey,
    editName,
    editingId,
    error,
    expandedWorkspaceIds,
    inviteDecisionId,
    inviteDetailErrorsById,
    inviteDetailLoadingById,
    inviteDetailsById,
    invites,
    isCreating,
    leavingWorkspaceId,
    leaveWorkspace,
    loadWorkspaceData,
    loadWorkspaceMembers,
    loading,
    openWorkspace,
    rejectInvite,
    setEditingWorkspace,
    toggleMembers,
    updateWorkspace,
    workspaceMembersById,
    workspaceMembersErrorById,
    workspaceMembersLoadingById,
    workspaces
  ]);
}
