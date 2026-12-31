import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppRuntime } from "../contexts/AppRuntimeContext";
import { useWorkspaceApp } from "../contexts/WorkspaceContext";
import { platform as defaultPlatform } from "../desktop/platform";
import type { HostFolderLink } from "../lib/types";

export function useOptionalAppRuntime() {
  try {
    const runtime = useAppRuntime();
    return {
      platform: runtime.platform ?? defaultPlatform,
      capabilities: runtime.capabilities ?? defaultPlatform.capabilities
    };
  } catch {
    return {
      platform: defaultPlatform,
      capabilities: defaultPlatform.capabilities
    };
  }
}

interface OpenWorkspaceHostFolderResponse {
  created: boolean;
  project: { id: string; name: string };
  hostFolder: HostFolderLink;
}

const listenersByWorkspace = new Map<string, Set<() => void>>();

function subscribeWorkspaceCodeFolders(workspaceId: string, listener: () => void): () => void {
  let listeners = listenersByWorkspace.get(workspaceId);
  if (!listeners) {
    listeners = new Set();
    listenersByWorkspace.set(workspaceId, listeners);
  }
  listeners.add(listener);
  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      listenersByWorkspace.delete(workspaceId);
    }
  };
}

export function notifyWorkspaceCodeFoldersChanged(workspaceId: string): void {
  for (const listener of listenersByWorkspace.get(workspaceId) ?? []) {
    listener();
  }
}

export function formatCompactHostPath(hostPath: string): string {
  const parts = hostPath.split(/[\\/]+/).filter(Boolean);
  if (parts.length <= 2) return hostPath;
  return `…/${parts.slice(-2).join("/")}`;
}

export function useWorkspaceCodeFolders(enabled: boolean) {
  const { api, activeWorkspaceId, refreshProjects, refreshEnvironments, setFlash } = useWorkspaceApp();
  const reloadProjects = refreshProjects ?? refreshEnvironments;
  const { platform, capabilities } = useOptionalAppRuntime();
  const navigate = useNavigate();
  const [folders, setFolders] = useState<HostFolderLink[]>([]);
  const [isBusy, setIsBusy] = useState(false);

  const loadFolders = useCallback(async (): Promise<void> => {
    if (!enabled || !activeWorkspaceId) {
      setFolders((current) => current.length === 0 ? current : []);
      return;
    }
    try {
      const response = await api.get<{ items: HostFolderLink[] }>(`/api/workspaces/${activeWorkspaceId}/host-folders`);
      setFolders(response.items ?? []);
    } catch {
      // Keep current folders if background refresh fails.
    }
  }, [activeWorkspaceId, api, enabled]);

  useEffect(() => {
    if (!enabled) {
      setFolders((current) => current.length === 0 ? current : []);
      return;
    }
    void loadFolders();
  }, [enabled, loadFolders]);

  useEffect(() => {
    if (!enabled || !activeWorkspaceId) return;
    return subscribeWorkspaceCodeFolders(activeWorkspaceId, () => {
      void loadFolders();
    });
  }, [activeWorkspaceId, enabled, loadFolders]);

  const foldersByProjectId = useMemo(() => {
    const map = new Map<string, HostFolderLink[]>();
    for (const folder of folders) {
      const list = map.get(folder.environmentId);
      if (list) list.push(folder);
      else map.set(folder.environmentId, [folder]);
    }
    return map;
  }, [folders]);

  const runMutation = useCallback(async <T,>(action: () => Promise<T>): Promise<T | null> => {
    setIsBusy(true);
    try {
      return await action();
    } catch (error) {
      setFlash({ tone: "error", text: error instanceof Error ? error.message : String(error) });
      return null;
    } finally {
      setIsBusy(false);
    }
  }, [setFlash]);

  const openFolder = useCallback(async (): Promise<void> => {
    if (!capabilities.isDesktop || !activeWorkspaceId) return;
    await runMutation(async () => {
      const picked = await platform.pickHostFolder();
      if (!picked) return;
      const result = await api.post<OpenWorkspaceHostFolderResponse>(
        `/api/workspaces/${activeWorkspaceId}/host-folders/open`,
        {
          deviceId: picked.deviceId,
          grantId: picked.grantId,
          name: picked.name,
          hostPath: picked.hostPath
        }
      );
      await reloadProjects();
      notifyWorkspaceCodeFoldersChanged(activeWorkspaceId);
      setFlash({
        tone: "success",
        text: result.created
          ? `Created project "${result.project.name}" for ${picked.name}.`
          : `Switched to "${result.project.name}".`
      });
      navigate(`/app/${activeWorkspaceId}/projects/${result.project.id}/tasks/new`);
    });
  }, [activeWorkspaceId, api, capabilities.isDesktop, navigate, platform, reloadProjects, runMutation, setFlash]);

  const addFolderToProject = useCallback(async (projectId: string): Promise<void> => {
    if (!capabilities.isDesktop || !activeWorkspaceId) return;
    await runMutation(async () => {
      const picked = await platform.pickHostFolder();
      if (!picked) return;
      await api.post<{ item: HostFolderLink }>(`/api/projects/${projectId}/host-folders`, {
        deviceId: picked.deviceId,
        grantId: picked.grantId,
        name: picked.name,
        hostPath: picked.hostPath
      });
      notifyWorkspaceCodeFoldersChanged(activeWorkspaceId);
      setFlash({ tone: "success", text: `Added "${picked.name}" to project.` });
    });
  }, [activeWorkspaceId, api, capabilities.isDesktop, platform, runMutation, setFlash]);

  const moveFolderToProject = useCallback(async (link: HostFolderLink, targetProjectId: string): Promise<void> => {
    if (!activeWorkspaceId || !targetProjectId || targetProjectId === link.environmentId) return;
    await runMutation(async () => {
      await api.patch<{ item: HostFolderLink }>(`/api/projects/${link.environmentId}/host-folders/${link.id}`, {
        targetProjectId
      });
      await reloadProjects();
      notifyWorkspaceCodeFoldersChanged(activeWorkspaceId);
      setFlash({ tone: "success", text: `Moved "${link.name}".` });
    });
  }, [activeWorkspaceId, api, reloadProjects, runMutation, setFlash]);

  const unlinkFolder = useCallback(async (link: HostFolderLink): Promise<void> => {
    if (!activeWorkspaceId) return;
    await runMutation(async () => {
      await api.delete(`/api/projects/${link.environmentId}/host-folders/${link.id}`);
      notifyWorkspaceCodeFoldersChanged(activeWorkspaceId);
      setFlash({ tone: "success", text: `Unlinked "${link.name}".` });
    });
  }, [activeWorkspaceId, api, runMutation, setFlash]);

  const revealFolder = useCallback(async (link: HostFolderLink): Promise<void> => {
    const result = await platform.revealPath({ absolutePath: link.hostPath });
    if (!result.ok) {
      setFlash({ tone: "error", text: result.error ?? "Could not open folder on this computer." });
    }
  }, [platform, setFlash]);

  return {
    folders,
    foldersByProjectId,
    isBusy,
    openFolder,
    addFolderToProject,
    moveFolderToProject,
    unlinkFolder,
    revealFolder
  };
}
