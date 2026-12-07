import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceNotification } from "../../../lib/types";

const NOTIFICATION_POLL_MS = 12_000;

/** The workspace's latest notifications. */
export function useWorkspaceNotificationFeed(api: ApiClient, activeWorkspaceId: string) {
  const [notifications, setNotifications] = useState<WorkspaceNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const loadNotifications = useCallback(async () => {
    if (!activeWorkspaceId) {
      setNotifications([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await api.get<{ items: WorkspaceNotification[] }>(
        `/api/workspaces/${activeWorkspaceId}/notifications?limit=150`
      );
      setNotifications(response.items);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [activeWorkspaceId, api]);

  const refresh = useCallback(() => setRefreshNonce((value) => value + 1), []);

  return { notifications, isLoading, loadError, loadNotifications, refreshNonce, refresh };
}

/** Loads now and then every 12 seconds; a manual refresh restarts the cycle. */
export function usePollWorkspaceNotifications(feed: ReturnType<typeof useWorkspaceNotificationFeed>): void {
  const { loadNotifications, refreshNonce } = feed;
  useEffect(() => {
    let cancelled = false;

    async function tick(): Promise<void> {
      if (cancelled) {
        return;
      }
      await loadNotifications();
    }

    void tick();
    const intervalId = window.setInterval(() => {
      void tick();
    }, NOTIFICATION_POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [loadNotifications, refreshNonce]);
}
