import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { FlashMessage } from "../../../lib/types";

export function useMemoryRefresh(input: { api: ApiClient; workspaceId: string; projectId: string | null; setFlash: (flash: FlashMessage) => void; onQueued: () => Promise<void> }) {
  const { api, workspaceId, projectId, setFlash, onQueued } = input;
  const [refreshing, setRefreshing] = useState(false);

  const refresh = useCallback(async () => {
    if (!projectId) return;
    setRefreshing(true);
    try {
      const response = await api.post<{ queued: boolean }>(`/api/workspaces/${workspaceId}/memory/refresh`, { projectId });
      setFlash({ tone: "success", text: response.queued ? "Memory refresh queued." : "A Memory refresh is already in progress." });
      await onQueued();
    } catch (error) {
      setFlash({ tone: "error", text: error instanceof Error ? error.message : "Unable to refresh Memory." });
    } finally {
      setRefreshing(false);
    }
  }, [api, onQueued, projectId, setFlash, workspaceId]);

  return { refresh, refreshing };
}
