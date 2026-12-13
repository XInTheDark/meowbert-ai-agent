import { useMemo, useState } from "react";
import type { NavigateFunction } from "react-router-dom";
import { createApiClient, type ApiClient } from "../../../lib/api";
import type {
  Environment,
  FlashMessage,
  TaskSummary,
  UserProfile,
  Workspace,
  WorkspaceSettings
} from "../../../lib/types";
import { useWorkspaceAccount } from "./useWorkspaceAccount";
import { useWorkspaceProjects } from "./useWorkspaceProjects";
import { useLoadProjectTasks, useProjectTasks } from "./useProjectTasks";
import { useWorkspaceSettingsState } from "./useWorkspaceSettingsState";
import { useRebootstrapOnProjectChange, useWorkspaceBootstrap } from "./useWorkspaceBootstrap";
import { useRedirectFromMissingProject, useRedirectFromMissingWorkspace } from "./useWorkspaceRouteGuards";
import { createWorkspaceLayoutMutations, type ProjectPatch } from "./workspaceLayoutMutations";

interface UseWorkspaceLayoutControllerInput {
  token: string;
  activeWorkspaceId: string;
  activeEnvironmentId: string | null;
  navigate: NavigateFunction;
  pathname: string;
  onSessionExpired: () => void;
  onReplaceSessionToken: (token: string) => void;
  setFlash: (flash: FlashMessage | null) => void;
}

interface WorkspaceLayoutControllerResult {
  api: ApiClient;
  user: UserProfile | null;
  workspaces: Workspace[];
  environments: Environment[];
  tasks: TaskSummary[];
  workspaceSettings: WorkspaceSettings | null;
  isWorkspaceSettingsLoading: boolean;
  isBootstrapping: boolean;
  isEnvironmentsLoading: boolean;
  isTasksLoading: boolean;
  navError: string | null;
  activeWorkspace: Workspace | undefined;
  activeEnvironment: Environment | undefined;
  refreshWorkspaces: () => Promise<void>;
  refreshEnvironments: () => Promise<void>;
  refreshTasks: () => Promise<void>;
  refreshWorkspaceSettings: () => Promise<void>;
  createWorkspace: (name: string) => Promise<void>;
  createEnvironment: (name: string) => Promise<void>;
  patchEnvironment: (environmentId: string, input: ProjectPatch) => Promise<void>;
  replaceSessionToken: (token: string) => void;
}

export function useWorkspaceLayoutController(
  input: UseWorkspaceLayoutControllerInput
): WorkspaceLayoutControllerResult {
  const { activeWorkspaceId, activeEnvironmentId, navigate } = input;
  const api = useMemo(() => createApiClient(input.token), [input.token]);
  const [navError, setNavError] = useState<string | null>(null);
  const account = useWorkspaceAccount(api);
  const projects = useWorkspaceProjects(api, activeWorkspaceId, setNavError);
  const projectTasks = useProjectTasks(api, activeEnvironmentId, setNavError);
  const settings = useWorkspaceSettingsState(api, activeWorkspaceId);

  const activeWorkspace = useMemo(
    () => account.workspaces.find((workspace) => workspace.id === activeWorkspaceId),
    [activeWorkspaceId, account.workspaces]
  );
  const activeEnvironment = useMemo(
    () => projects.environments.find((environment) => environment.id === activeEnvironmentId),
    [projects.environments, activeEnvironmentId]
  );

  const { isBootstrapping, bootstrapWorkspace } = useWorkspaceBootstrap({
    api,
    activeWorkspaceId,
    activeEnvironmentId,
    navigate,
    onSessionExpired: input.onSessionExpired,
    setFlash: input.setFlash,
    setNavError,
    targets: {
      setUser: account.setUser,
      setWorkspaces: account.setWorkspaces,
      setEnvironments: projects.setEnvironments,
      setEnvironmentsWorkspaceId: projects.setEnvironmentsWorkspaceId,
      setWorkspaceSettings: settings.setWorkspaceSettings,
      refreshWorkspaces: account.refreshWorkspaces
    }
  });
  useRedirectFromMissingWorkspace({
    isBootstrapping,
    workspaces: account.workspaces,
    activeWorkspaceId,
    isSuperAdmin: account.user?.is_super_admin,
    navigate
  });
  useRebootstrapOnProjectChange({
    isBootstrapping,
    activeWorkspaceId,
    activeEnvironmentId,
    environments: projects.environments,
    setEnvironmentsWorkspaceId: projects.setEnvironmentsWorkspaceId,
    bootstrapWorkspace,
    setNavError
  });
  useLoadProjectTasks(activeEnvironmentId, projectTasks, setNavError);
  useRedirectFromMissingProject({
    environments: projects.environments,
    hasLoadedEnvironments: projects.hasLoadedEnvironments,
    isEnvironmentsLoading: projects.isEnvironmentsLoading,
    activeEnvironmentId,
    activeWorkspaceId,
    pathname: input.pathname,
    navigate
  });

  const mutations = createWorkspaceLayoutMutations({
    api,
    activeWorkspaceId,
    navigate,
    setFlash: input.setFlash,
    setNavError,
    setEnvironments: projects.setEnvironments,
    setEnvironmentsWorkspaceId: projects.setEnvironmentsWorkspaceId,
    refreshWorkspaces: account.refreshWorkspaces,
    refreshEnvironments: projects.refreshEnvironments
  });

  return {
    api,
    user: account.user,
    workspaces: account.workspaces,
    environments: projects.environments,
    tasks: projectTasks.tasks,
    workspaceSettings: settings.workspaceSettings,
    isWorkspaceSettingsLoading: settings.isWorkspaceSettingsLoading,
    isBootstrapping,
    isEnvironmentsLoading: projects.isEnvironmentsLoading,
    isTasksLoading: projectTasks.isTasksLoading,
    navError,
    activeWorkspace,
    activeEnvironment,
    refreshWorkspaces: account.refreshWorkspaces,
    refreshEnvironments: projects.refreshEnvironments,
    refreshTasks: projectTasks.refreshTasks,
    refreshWorkspaceSettings: settings.refreshWorkspaceSettings,
    ...mutations,
    replaceSessionToken: input.onReplaceSessionToken
  };
}
