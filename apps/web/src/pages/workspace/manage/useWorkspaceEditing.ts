import { useCallback, useState } from "react";
import { DEFAULT_WORKSPACE_ICON_KEY, normalizeWorkspaceIconKey, type WorkspaceIconKey } from "@meowbert/shared/workspace-icons";
import { normalizeWorkspaceType, type WorkspaceType } from "@meowbert/shared/workspace-type";
import type { WorkspaceListItem } from "./workspaceManageTypes";

/** The workspace row being renamed, with its draft name, icon, and type. */
export function useWorkspaceEditing() {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editIconKey, setEditIconKey] = useState<WorkspaceIconKey>(DEFAULT_WORKSPACE_ICON_KEY);
  const [editWorkspaceType, setEditWorkspaceType] = useState<WorkspaceType>("standard");

  const setEditingWorkspace = useCallback((workspace: WorkspaceListItem | null): void => {
    setEditingId(workspace?.id ?? null);
    setEditName(workspace?.name ?? "");
    setEditIconKey(normalizeWorkspaceIconKey(workspace?.iconKey));
    setEditWorkspaceType(normalizeWorkspaceType(workspace?.workspaceType));
  }, []);

  return {
    editingId,
    setEditingId,
    editName,
    setEditName,
    editIconKey,
    setEditIconKey,
    editWorkspaceType,
    setEditWorkspaceType,
    setEditingWorkspace
  };
}

export type WorkspaceEditing = ReturnType<typeof useWorkspaceEditing>;
