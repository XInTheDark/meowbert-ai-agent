import { useCallback, useState } from "react";
import type { WorkspaceType } from "@meowbert/shared/workspace-type";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceEditing } from "./useWorkspaceEditing";
import type { WorkspaceListItem } from "./workspaceManageTypes";

type Flash = { tone: "success" | "error"; text: string } | null;

function readErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface UseWorkspaceChangesInput {
  api: ApiClient;
  activeWorkspaceId: string;
  workspaces: WorkspaceListItem[];
  editing: WorkspaceEditing;
  setFlash: (flash: Flash) => void;
  setError: (error: string | null) => void;
  /** Reloads this page's lists, then the app's workspace list. */
  reloadWorkspaces: () => Promise<void>;
  openWorkspace: (workspaceId: string) => void;
}

/** Creating, renaming, deleting and leaving workspaces. */
export function useWorkspaceChanges(input: UseWorkspaceChangesInput) {
  const { activeWorkspaceId, api, openWorkspace, reloadWorkspaces, setError, setFlash, workspaces } = input;
  const { editIconKey, editName, editWorkspaceType, setEditingId } = input.editing;
  const [isCreating, setIsCreating] = useState(false);
  const [leavingWorkspaceId, setLeavingWorkspaceId] = useState<string | null>(null);

  /** After the active workspace is removed, moves to another one the user still has. */
  const leaveRemovedWorkspace = useCallback((removedId: string) => {
    if (removedId !== activeWorkspaceId) {
      return;
    }
    const nextWorkspace = workspaces.find((workspace) => workspace.id !== removedId);
    if (nextWorkspace) {
      openWorkspace(nextWorkspace.id);
    }
  }, [activeWorkspaceId, openWorkspace, workspaces]);

  const createWorkspace = useCallback(async (
    name: string,
    options: { onDevice?: boolean; workspaceType?: WorkspaceType } = {}
  ): Promise<boolean> => {
    const trimmed = name.trim();
    if (!trimmed) {
      return false;
    }
    const workspaceType = options.workspaceType ?? "standard";
    const onDevice = options.onDevice === true;

    setIsCreating(true);
    setError(null);
    try {
      const response = onDevice
        ? await window.meowbertDesktop?.createDeviceWorkspace?.(trimmed, workspaceType)
        : await api.post<{ id: string; name: string; iconKey?: string }>("/api/workspaces", {
            name: trimmed,
            workspaceType
          });
      if (!response) return false;
      setFlash({ tone: "success", text: "Workspace created." });
      await reloadWorkspaces();
      openWorkspace(response.id);
      return true;
    } catch (err) {
      setError(readErrorMessage(err));
      return false;
    } finally {
      setIsCreating(false);
    }
  }, [api, openWorkspace, reloadWorkspaces, setError, setFlash]);

  const updateWorkspace = useCallback(async (id: string): Promise<void> => {
    const trimmed = editName.trim();
    if (!trimmed) {
      return;
    }

    try {
      await api.patch(`/api/workspaces/${id}`, {
        name: trimmed,
        iconKey: editIconKey,
        workspaceType: editWorkspaceType
      });
      setFlash({ tone: "success", text: "Workspace updated." });
      setEditingId(null);
      await reloadWorkspaces();
    } catch (err) {
      setFlash({ tone: "error", text: readErrorMessage(err) });
    }
  }, [api, editIconKey, editName, editWorkspaceType, reloadWorkspaces, setEditingId, setFlash]);

  const deleteWorkspace = useCallback(async (id: string, name: string): Promise<void> => {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) {
      return;
    }

    try {
      await api.delete(`/api/workspaces/${id}`);
      setFlash({ tone: "success", text: "Workspace deleted." });
      await reloadWorkspaces();
      leaveRemovedWorkspace(id);
    } catch (err) {
      setFlash({ tone: "error", text: readErrorMessage(err) });
    }
  }, [api, leaveRemovedWorkspace, reloadWorkspaces, setFlash]);

  const leaveWorkspace = useCallback(async (workspace: WorkspaceListItem): Promise<void> => {
    if (!confirm(`Leave "${workspace.name}"? You will lose access to its chats, files, tasks, and notifications.`)) {
      return;
    }

    setLeavingWorkspaceId(workspace.id);
    try {
      await api.delete(`/api/workspaces/${workspace.id}/membership`);
      setFlash({ tone: "success", text: `Left ${workspace.name}.` });
      await reloadWorkspaces();
      leaveRemovedWorkspace(workspace.id);
    } catch (err) {
      setFlash({ tone: "error", text: readErrorMessage(err) });
    } finally {
      setLeavingWorkspaceId(null);
    }
  }, [api, leaveRemovedWorkspace, reloadWorkspaces, setFlash]);

  return { isCreating, leavingWorkspaceId, createWorkspace, updateWorkspace, deleteWorkspace, leaveWorkspace };
}
