import type { WorkspacePackvcsCopySource, WorkspacePackvcsSettings } from "@meowbert/shared";
import { useEffect, useState } from "react";
import type { ApiClient } from "../../../lib/api";

export interface WorkspacePackvcsData {
  settings: WorkspacePackvcsSettings;
  copySources: WorkspacePackvcsCopySource[];
}

export type PackvcsAction = "save" | "remove" | "copy";

// Kept with the action that failed, so the message shows beside its control.
export interface PackvcsFailure {
  action: PackvcsAction | "load";
  message: string;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Mount one per workspace (keyed by id), so a late response can't land on another workspace.
export function useWorkspacePackvcs(api: ApiClient, workspaceId: string) {
  const path = `/api/workspaces/${workspaceId}/packvcs`;
  const [data, setData] = useState<WorkspacePackvcsData | null>(null);
  const [failure, setFailure] = useState<PackvcsFailure | null>(null);
  const [pending, setPending] = useState<PackvcsAction | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.get<WorkspacePackvcsData>(path)
      .then((response) => { if (!cancelled) setData(response); })
      .catch((error) => { if (!cancelled) setFailure({ action: "load", message: errorText(error) }); });
    return () => { cancelled = true; };
  }, [api, path]);

  async function apply(action: PackvcsAction, request: () => Promise<WorkspacePackvcsData>): Promise<boolean> {
    setPending(action);
    setFailure(null);
    try {
      setData(await request());
      return true;
    } catch (error) {
      setFailure({ action, message: errorText(error) });
      return false;
    } finally {
      setPending(null);
    }
  }

  return {
    data,
    failure,
    pending,
    save: (body: { rcloneConfig: string | null; repositories: string | null }) =>
      apply("save", () => api.put<WorkspacePackvcsData>(path, body)),
    remove: () => apply("remove", () => api.delete<WorkspacePackvcsData>(path)),
    copyFrom: (sourceWorkspaceId: string) =>
      apply("copy", () => api.post<WorkspacePackvcsData>(`${path}/copy`, { sourceWorkspaceId }))
  };
}

export type WorkspacePackvcsController = ReturnType<typeof useWorkspacePackvcs>;
