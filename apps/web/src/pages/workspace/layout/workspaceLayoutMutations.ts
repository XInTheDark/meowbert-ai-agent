import type { NavigateFunction } from "react-router-dom";
import type { ApiClient } from "../../../lib/api";
import type { Environment, FlashMessage } from "../../../lib/types";
import { upsertEnvironment } from "./projectListOrder";
import { saveLastWorkspaceId } from "./utils";

export type ProjectPatch = { name?: string; status?: "active" | "archived" | "error"; jsonPayload?: Record<string, unknown> };

interface WorkspaceLayoutMutationDeps {
  api: ApiClient;
  activeWorkspaceId: string;
  navigate: NavigateFunction;
  setFlash: (flash: FlashMessage | null) => void;
  setNavError: (error: string | null) => void;
  setEnvironments: (update: (current: Environment[]) => Environment[]) => void;
  setEnvironmentsWorkspaceId: (workspaceId: string | null) => void;
  refreshWorkspaces: () => Promise<void>;
  refreshEnvironments: () => Promise<void>;
}

/** Creating workspaces and projects and editing projects from the layout, each opening or refreshing what it changed. */
export function createWorkspaceLayoutMutations(deps: WorkspaceLayoutMutationDeps) {
  const { api, activeWorkspaceId } = deps;

  async function createWorkspace(name: string): Promise<void> {
    const payload = await api.post<{ id: string; name: string; iconKey?: string }>("/api/workspaces", { name });
    api.invalidateGet?.();
    await deps.refreshWorkspaces();
    saveLastWorkspaceId(payload.id);
    deps.navigate(`/app/${payload.id}/projects`);
    deps.setFlash({ tone: "success", text: "Workspace created." });
  }

  async function createEnvironment(name: string): Promise<void> {
    if (!activeWorkspaceId) {
      throw new Error("Select a workspace first");
    }

    const created = await api.post<{ id: string; name: string; rootPath?: string }>(
      `/api/workspaces/${activeWorkspaceId}/projects`,
      { name }
    );
    const createdAt = new Date().toISOString();
    api.invalidateGet?.({ pathPrefix: `/api/workspaces/${activeWorkspaceId}` });
    deps.setEnvironments((current) =>
      upsertEnvironment(current, {
        id: created.id,
        workspace_id: activeWorkspaceId,
        name: created.name,
        status: "active",
        root_path: created.rootPath,
        created_at: createdAt,
        updated_at: createdAt
      })
    );
    deps.setEnvironmentsWorkspaceId(activeWorkspaceId);
    deps.navigate(`/app/${activeWorkspaceId}/projects/${created.id}`);
    deps.setFlash({ tone: "success", text: "Project created." });
    void deps.refreshEnvironments().catch((error) => {
      deps.setNavError(error instanceof Error ? error.message : String(error));
    });
  }

  async function patchEnvironment(environmentId: string, patch: ProjectPatch): Promise<void> {
    await api.patch(`/api/projects/${environmentId}`, patch);
    api.invalidateGet?.({ pathPrefix: `/api/projects/${environmentId}` });
    api.invalidateGet?.({ pathPrefix: `/api/workspaces/${activeWorkspaceId}` });
    await deps.refreshEnvironments();
  }

  return { createWorkspace, createEnvironment, patchEnvironment };
}
