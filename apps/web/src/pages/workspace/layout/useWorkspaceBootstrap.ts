import { useCallback, useEffect, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { useLatestValueRef } from "../../../hooks/useLatestValueRef";
import type { ApiClient } from "../../../lib/api";
import { API_CACHE_TTLS } from "../../../lib/api-cache";
import type { Environment, FlashMessage, UserProfile, Workspace, WorkspaceSettings } from "../../../lib/types";
import { sortEnvironments } from "./projectListOrder";
import { clearLastWorkspaceId, saveLastWorkspaceId } from "./utils";
import { isUnavailableWorkspaceBootstrapError, shouldLogoutForWorkspaceBootstrapError } from "./workspaceBootstrapErrors";

interface WorkspaceBootstrapResponse {
  user: UserProfile;
  workspaces: Workspace[];
  projects: Environment[];
  workspaceSettings: WorkspaceSettings;
  activeProject: Environment | null;
}

/** Where a bootstrap payload lands: the account, the project list and the workspace settings. */
interface WorkspaceBootstrapTargets {
  setUser: (user: UserProfile) => void;
  setWorkspaces: (workspaces: Workspace[]) => void;
  setEnvironments: (environments: Environment[]) => void;
  setEnvironmentsWorkspaceId: (workspaceId: string | null) => void;
  setWorkspaceSettings: (settings: WorkspaceSettings) => void;
  refreshWorkspaces: () => Promise<void>;
}

interface WorkspaceBootstrapInput {
  api: ApiClient;
  activeWorkspaceId: string;
  activeEnvironmentId: string | null;
  navigate: NavigateFunction;
  onSessionExpired: () => void;
  setFlash: (flash: FlashMessage | null) => void;
  setNavError: (error: string | null) => void;
  targets: WorkspaceBootstrapTargets;
}

/** Loads the account, projects and settings for the open workspace in one request, cached copy first. */
function useBootstrapWorkspaceLoader(input: WorkspaceBootstrapInput) {
  const { api, activeWorkspaceId } = input;
  const { setUser, setWorkspaces, setEnvironments, setEnvironmentsWorkspaceId, setWorkspaceSettings, refreshWorkspaces } = input.targets;

  const applyBootstrapPayload = useCallback((payload: WorkspaceBootstrapResponse): void => {
    const sortedProjects = sortEnvironments(payload.projects);
    setUser(payload.user);
    setWorkspaces(payload.workspaces);
    setEnvironments(sortedProjects);
    setWorkspaceSettings(payload.workspaceSettings);
    setEnvironmentsWorkspaceId(activeWorkspaceId);
    const visiting = payload.workspaces.some((workspace) => workspace.id === activeWorkspaceId && workspace.visiting);
    if (activeWorkspaceId && !visiting) {
      saveLastWorkspaceId(activeWorkspaceId);
    }
    api.primeGet?.("/api/auth/me", {
      user: payload.user,
      workspaces: payload.workspaces.filter((workspace) => !workspace.visiting)
    });
    api.primeGet?.(`/api/workspaces/${activeWorkspaceId}/projects`, { items: sortedProjects });
    api.primeGet?.(`/api/workspaces/${activeWorkspaceId}/settings`, payload.workspaceSettings);
    if (payload.activeProject) {
      api.primeGet?.(`/api/projects/${payload.activeProject.id}`, payload.activeProject);
    }
  }, [api, activeWorkspaceId, setEnvironments, setEnvironmentsWorkspaceId, setUser, setWorkspaceSettings, setWorkspaces]);

  return useCallback(async (projectId?: string | null): Promise<void> => {
    if (!activeWorkspaceId) {
      await refreshWorkspaces();
      return;
    }

    const searchParams = new URLSearchParams();
    if (projectId) {
      searchParams.set("projectId", projectId);
    }
    const bootstrapPath = `/api/workspaces/${activeWorkspaceId}/bootstrap${searchParams.toString() ? `?${searchParams.toString()}` : ""}`;
    const cached = api.cachedGet?.<WorkspaceBootstrapResponse>(bootstrapPath, {
      ttlMs: API_CACHE_TTLS.workspaceMetadata
    });

    if (cached) {
      if (cached.data) {
        applyBootstrapPayload(cached.data);
      }
      const payload = await cached.promise;
      applyBootstrapPayload(payload);
      return;
    }

    const payload = await api.get<WorkspaceBootstrapResponse>(bootstrapPath);
    applyBootstrapPayload(payload);
  }, [api, applyBootstrapPayload, activeWorkspaceId, refreshWorkspaces]);
}

/**
 * Bootstraps the workspace when it opens. An expired session signs out, a workspace the user can no longer
 * open sends them home, and any other failure is shown as a navigation error.
 */
export function useWorkspaceBootstrap(input: WorkspaceBootstrapInput) {
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const bootstrapWorkspace = useBootstrapWorkspaceLoader(input);
  const { api, activeWorkspaceId } = input;
  // Read, not watched: the router gives `navigate` a new identity on every page change, and
  // bootstrapping again would put the whole workspace back behind its loading screen.
  const latest = useLatestValueRef(input);

  useEffect(() => {
    let cancelled = false;
    const { activeEnvironmentId, navigate, onSessionExpired, setFlash, setNavError } = latest.current;

    async function bootstrap(): Promise<void> {
      setIsBootstrapping(true);
      setNavError(null);
      try {
        await bootstrapWorkspace(activeEnvironmentId);
      } catch (error) {
        if (!cancelled) {
          if (shouldLogoutForWorkspaceBootstrapError(error)) {
            onSessionExpired();
            setFlash({ tone: "error", text: "Session expired. Please sign in again." });
          } else if (isUnavailableWorkspaceBootstrapError(error)) {
            clearLastWorkspaceId();
            navigate("/app", { replace: true });
          } else {
            setNavError(error instanceof Error ? error.message : "Could not load your workspace right now.");
          }
        }
      } finally {
        if (!cancelled) {
          setIsBootstrapping(false);
        }
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
    // The project is read once when the workspace opens; project switches re-bootstrap separately.
  }, [api, bootstrapWorkspace, activeWorkspaceId, latest]);

  return { isBootstrapping, bootstrapWorkspace };
}

/**
 * After the first bootstrap, opening another project bootstraps again so its project data is primed.
 * An empty project list is marked as not yet loaded for this workspace.
 */
export function useRebootstrapOnProjectChange(input: {
  isBootstrapping: boolean;
  activeWorkspaceId: string;
  activeEnvironmentId: string | null;
  environments: Environment[];
  setEnvironmentsWorkspaceId: (workspaceId: string | null) => void;
  bootstrapWorkspace: (projectId?: string | null) => Promise<void>;
  setNavError: (error: string | null) => void;
}): void {
  const { isBootstrapping, activeWorkspaceId, activeEnvironmentId, bootstrapWorkspace } = input;
  const environmentsEmpty = input.environments.length === 0;
  const { setEnvironmentsWorkspaceId, setNavError } = input;
  useEffect(() => {
    if (isBootstrapping) {
      return;
    }

    if (environmentsEmpty) {
      setEnvironmentsWorkspaceId(null);
    }
    void bootstrapWorkspace(activeEnvironmentId).catch((error) => {
      setNavError(error instanceof Error ? error.message : String(error));
    });
    // The project list is read, not watched: loading it must not trigger another bootstrap.
  }, [bootstrapWorkspace, activeEnvironmentId, activeWorkspaceId, isBootstrapping]);
}
