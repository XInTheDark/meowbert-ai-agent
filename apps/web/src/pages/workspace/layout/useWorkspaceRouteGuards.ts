import { useEffect } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { Environment, Workspace } from "../../../lib/types";

/** Leaves a workspace that is not in the user's list for their first one. Super admins may open any workspace by link. */
export function useRedirectFromMissingWorkspace(input: {
  isBootstrapping: boolean;
  workspaces: Workspace[];
  activeWorkspaceId: string;
  isSuperAdmin: boolean | undefined;
  navigate: NavigateFunction;
}): void {
  const { isBootstrapping, workspaces, activeWorkspaceId, isSuperAdmin, navigate } = input;
  useEffect(() => {
    if (isBootstrapping || workspaces.length === 0) {
      return;
    }

    const workspaceExists = workspaces.some((workspace) => workspace.id === activeWorkspaceId);
    if (!workspaceExists && !isSuperAdmin) {
      navigate(`/app/${workspaces[0].id}/projects`, { replace: true });
    }
  }, [activeWorkspaceId, navigate, isBootstrapping, isSuperAdmin, workspaces]);
}

/** Leaves a project page for the project list once the loaded list shows that project is gone. */
export function useRedirectFromMissingProject(input: {
  environments: Environment[];
  hasLoadedEnvironments: boolean;
  isEnvironmentsLoading: boolean;
  activeEnvironmentId: string | null;
  activeWorkspaceId: string;
  pathname: string;
  navigate: NavigateFunction;
}): void {
  const { environments, hasLoadedEnvironments, isEnvironmentsLoading, activeEnvironmentId, activeWorkspaceId, pathname, navigate } = input;
  useEffect(() => {
    if (!activeEnvironmentId || !hasLoadedEnvironments || isEnvironmentsLoading) {
      return;
    }

    const currentExists = environments.some((environment) => environment.id === activeEnvironmentId);
    if (!currentExists && pathname.includes("/projects/")) {
      navigate(`/app/${activeWorkspaceId}/projects`, { replace: true });
    }
  }, [environments, hasLoadedEnvironments, activeEnvironmentId, activeWorkspaceId, navigate, pathname, isEnvironmentsLoading]);
}
