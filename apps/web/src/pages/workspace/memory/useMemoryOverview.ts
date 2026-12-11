import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiClient } from "../../../lib/api";

export interface MemoryRefresh {
  id: string;
  status: "queued" | "running" | "succeeded" | "failed";
  task_id: string | null;
  created_at: string;
  completed_at: string | null;
  error_summary: string | null;
}

export interface MemoryOverview {
  enabled: boolean;
  latestRefresh: MemoryRefresh | null;
}

interface OverviewState {
  loading: boolean;
  memory: MemoryOverview | null;
  historyAvailable: boolean;
  error: string | null;
}

// Whether Memory is on, its latest refresh, and whether history can be shown. Files of a device
// workspace are only reachable on that device, so memory is null there.
export function useMemoryOverview(input: { api: ApiClient; workspaceId: string; projectId: string | null; filesAvailable: boolean }) {
  const { api, workspaceId, projectId, filesAvailable } = input;
  const [state, setState] = useState<OverviewState>({ loading: true, memory: null, historyAvailable: false, error: null });
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
    const [memory, history] = await Promise.allSettled([
      filesAvailable ? api.get<MemoryOverview>(`/api/workspaces/${workspaceId}/memory${query}`) : Promise.resolve(null),
      api.get<{ available: boolean }>(`/api/workspaces/${workspaceId}/memory/history/status`)
    ]);
    if (request !== latest.current) return;
    setState({
      loading: false,
      memory: memory.status === "fulfilled" ? memory.value : null,
      historyAvailable: history.status === "fulfilled" && history.value?.available === true,
      error: memory.status === "rejected" ? (memory.reason instanceof Error ? memory.reason.message : "Unable to load Memory.") : null
    });
  }, [api, filesAvailable, projectId, workspaceId]);

  useEffect(() => {
    setState((current) => ({ ...current, loading: true }));
    void reload();
  }, [reload]);

  return { ...state, reload };
}
