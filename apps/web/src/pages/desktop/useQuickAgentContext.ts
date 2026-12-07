import { useCallback, useEffect, useState } from "react";
import type { DesktopActiveContext } from "../../desktop/platform";
import type { ApiClient } from "../../lib/api";
import type { Environment, UserProfile, Workspace, WorkspaceSettings } from "../../lib/types";

function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Keeps the selection when it is still listed, else prefers the main window's choice, else the first item. */
function pickListedId(items: Array<{ id: string }>, current: string | null, preferred: string | null): string | null {
  if (current && items.some((item) => item.id === current)) {
    return current;
  }
  if (preferred && items.some((item) => item.id === preferred)) {
    return preferred;
  }
  return items[0]?.id ?? null;
}

/**
 * The workspace and project Quick Agent creates tasks in. It starts from the main window's active
 * context and loads the signed-in user, their workspaces, the selected workspace's projects and
 * its settings.
 */
export function useQuickAgentContext(input: {
  api: ApiClient | null;
  activeContext: DesktopActiveContext;
  setError: (error: string | null) => void;
}) {
  const { activeContext, api, setError } = input;
  const [user, setUser] = useState<UserProfile | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [workspaceSettingsById, setWorkspaceSettingsById] = useState<Record<string, WorkspaceSettings>>({});
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(activeContext.workspaceId);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(activeContext.environmentId);
  const [isContextLoading, setIsContextLoading] = useState(false);

  useEffect(() => {
    setSelectedWorkspaceId(activeContext.workspaceId);
    setSelectedEnvironmentId(activeContext.environmentId);
  }, [activeContext.workspaceId, activeContext.environmentId]);

  useEffect(() => {
    if (!api) {
      return;
    }

    let cancelled = false;
    setIsContextLoading(true);

    void api.get<{ user: UserProfile; workspaces: Workspace[] }>("/api/auth/me")
      .then((response) => {
        if (cancelled) {
          return;
        }

        setUser(response.user);
        setWorkspaces(response.workspaces);
        setSelectedWorkspaceId((current) => pickListedId(response.workspaces, current, activeContext.workspaceId));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(readErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsContextLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeContext.workspaceId, api]);

  useEffect(() => {
    if (!api || !selectedWorkspaceId) {
      setEnvironments([]);
      setSelectedEnvironmentId(null);
      return;
    }

    let cancelled = false;
    setIsContextLoading(true);

    void api.get<{ items: Environment[] }>(`/api/workspaces/${selectedWorkspaceId}/projects`)
      .then((response) => {
        if (cancelled) {
          return;
        }

        setEnvironments(response.items);
        const preferredEnvironmentId = activeContext.workspaceId === selectedWorkspaceId ? activeContext.environmentId : null;
        setSelectedEnvironmentId((current) => pickListedId(response.items, current, preferredEnvironmentId));
      })
      .catch((err) => {
        if (!cancelled) {
          setError(readErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsContextLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeContext.environmentId, activeContext.workspaceId, api, selectedWorkspaceId]);

  useEffect(() => {
    if (!api || !selectedWorkspaceId) {
      return;
    }

    let cancelled = false;
    void api.get<WorkspaceSettings>(`/api/workspaces/${selectedWorkspaceId}/settings`)
      .then((settings) => {
        if (!cancelled) {
          setWorkspaceSettingsById((current) => ({ ...current, [selectedWorkspaceId]: settings }));
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [api, selectedWorkspaceId]);

  const handleWorkspaceChange = useCallback((nextWorkspaceId: string) => {
    setSelectedWorkspaceId(nextWorkspaceId || null);
    setSelectedEnvironmentId(null);
    setError(null);
  }, []);

  const handleEnvironmentChange = useCallback((nextEnvironmentId: string) => {
    setSelectedEnvironmentId(nextEnvironmentId || null);
    setError(null);
  }, []);

  return {
    user,
    workspaces,
    environments,
    selectedWorkspaceId,
    selectedEnvironmentId,
    selectedWorkspace: workspaces.find((workspace) => workspace.id === selectedWorkspaceId) ?? null,
    selectedEnvironment: environments.find((environment) => environment.id === selectedEnvironmentId) ?? null,
    selectedWorkspaceSettings: selectedWorkspaceId ? workspaceSettingsById[selectedWorkspaceId] : null,
    isContextLoading,
    handleWorkspaceChange,
    handleEnvironmentChange
  };
}

export type QuickAgentContext = ReturnType<typeof useQuickAgentContext>;
