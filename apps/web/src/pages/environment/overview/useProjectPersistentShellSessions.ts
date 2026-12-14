import { useCallback, useEffect, useRef, useState } from "react";
import { useVisibleInterval } from "../../../hooks/useVisibleInterval";
import type { ApiClient } from "../../../lib/api";
import type { PersistentShellSessionListResponse, PersistentShellSessionSummary } from "../../../lib/types";

// Live shells change every few seconds; with none running, polling only has to notice a new one.
const LIVE_POLL_INTERVAL_MS = 5_000;
const IDLE_POLL_INTERVAL_MS = 30_000;
const LIVE_STATUSES = new Set(["starting", "running", "idle"]);

function getPersistentShellSessionsBasePath(input: {
  projectId?: string | null;
  taskId?: string | null;
}): string | null {
  if (input.taskId) return `/api/tasks/${input.taskId}/persistent-shell-sessions`;
  if (input.projectId) return `/api/projects/${input.projectId}/persistent-shell-sessions`;
  return null;
}

export function useProjectPersistentShellSessions(input: {
  api: ApiClient;
  projectId?: string | null;
  taskId?: string | null;
  includeOutput: boolean;
}) {
  const [items, setItems] = useState<PersistentShellSessionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const refresh = useCallback(() => {
    setRefreshNonce((value) => value + 1);
  }, []);

  const terminateSession = useCallback(async (sessionId: string): Promise<void> => {
    const basePath = getPersistentShellSessionsBasePath(input);
    if (!basePath) return;
    await input.api.post(`${basePath}/${sessionId}/terminate`, {});
    refresh();
  }, [input.api, input.projectId, input.taskId, refresh]);

  const terminateAll = useCallback(async (): Promise<void> => {
    const basePath = getPersistentShellSessionsBasePath(input);
    if (!basePath) return;
    await input.api.post(`${basePath}/terminate-all`, {});
    refresh();
  }, [input.api, input.projectId, input.taskId, refresh]);

  const basePath = getPersistentShellSessionsBasePath(input);
  const path = basePath
    ? `${basePath}?includeOutput=${input.includeOutput ? "true" : "false"}` + (input.includeOutput ? "&outputTailLines=800" : "")
    : null;
  const pathRef = useRef(path);
  pathRef.current = path;
  // Polls mostly return what the page already shows; keeping the same list spares the page a redraw.
  const shownItemsJsonRef = useRef<string | null>(null);

  const load = useCallback(async (): Promise<void> => {
    const requestedPath = pathRef.current;
    if (!requestedPath) return;
    try {
      const response = await input.api.get<PersistentShellSessionListResponse>(requestedPath);
      if (pathRef.current !== requestedPath) return;
      const itemsJson = JSON.stringify(response.items);
      if (itemsJson !== shownItemsJsonRef.current) {
        shownItemsJsonRef.current = itemsJson;
        setItems(response.items);
      }
      setError(null);
    } catch (error) {
      if (pathRef.current === requestedPath) setError(error instanceof Error ? error.message : String(error));
    } finally {
      if (pathRef.current === requestedPath) setIsLoading(false);
    }
  }, [input.api]);

  useEffect(() => {
    if (!path) {
      shownItemsJsonRef.current = null;
      setItems([]);
      setError(null);
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    void load();
  }, [load, path, refreshNonce]);

  const hasLiveSession = items.some((item) => LIVE_STATUSES.has(item.status));
  useVisibleInterval(load, path ? (hasLiveSession ? LIVE_POLL_INTERVAL_MS : IDLE_POLL_INTERVAL_MS) : null);

  return { items, isLoading, error, refresh, terminateSession, terminateAll };
}
