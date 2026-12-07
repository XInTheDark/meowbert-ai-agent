import { useMemo } from "react";
import { useAppRuntime } from "../../../contexts/AppRuntimeContext";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";
import { buildDefaultTaskToolOptions } from "../../../task/taskInputDrafts";

/** The workspace and runtime values every connector tab depends on. */
export function useConnectorsWorkspaceContext() {
  const { api, activeWorkspaceId, environments, setFlash, workspaces, workspaceSettings } = useWorkspaceApp();
  const { capabilities, platform } = useAppRuntime();
  const activeEnvironments = useMemo(
    () => environments.filter((environment) => environment.status === "active"),
    [environments]
  );
  const activeWorkspaceRole = useMemo(
    () => workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.role ?? null,
    [workspaces, activeWorkspaceId]
  );
  const workspaceMemoryEnabled = workspaceSettings?.memoryEnabled === true;
  const defaultToolOptions = useMemo(
    () => buildDefaultTaskToolOptions({ memorySearch: workspaceMemoryEnabled }),
    [workspaceMemoryEnabled]
  );

  return {
    api,
    activeWorkspaceId,
    setFlash,
    capabilities,
    platform,
    activeEnvironments,
    activeWorkspaceRole,
    workspaceMemoryEnabled,
    defaultToolOptions
  };
}
