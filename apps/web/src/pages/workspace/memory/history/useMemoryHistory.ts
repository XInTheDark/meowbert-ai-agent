import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryHistoryStep, MemoryHistoryStepDetail } from "@meowbert/shared/memory-history-types";
import type { ApiClient } from "../../../../lib/api";

interface HistoryPage {
  steps: MemoryHistoryStep[];
  hasMore: boolean;
}

const message = (error: unknown) => (error instanceof Error ? error.message : "Unable to load history.");

export function useMemoryHistory(input: { api: ApiClient; workspaceId: string; projectId: string | null; onError: (text: string) => void }) {
  const { api, workspaceId, projectId, onError } = input;
  const [page, setPage] = useState<HistoryPage>({ steps: [], hasMore: false });
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MemoryHistoryStepDetail | null>(null);
  const latest = useRef(0);
  const base = `/api/workspaces/${workspaceId}/memory/history`;
  const query = useCallback((extra: Record<string, string> = {}) => {
    const params = new URLSearchParams({ ...extra, ...(projectId ? { projectId } : {}) }).toString();
    return params ? `?${params}` : "";
  }, [projectId]);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const response = await api.get<HistoryPage>(`${base}${query()}`);
      if (request !== latest.current) return;
      setPage(response);
      setSelectedId(response.steps[0]?.id ?? null);
    } catch (error) {
      if (request === latest.current) onError(message(error));
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [api, base, onError, query]);

  const loadMore = useCallback(async () => {
    const before = page.steps[page.steps.length - 1]?.id;
    if (!before) return;
    const request = latest.current;
    try {
      const response = await api.get<HistoryPage>(`${base}${query({ before })}`);
      if (request === latest.current) setPage((current) => ({ steps: [...current.steps, ...response.steps], hasMore: response.hasMore }));
    } catch (error) {
      onError(message(error));
    }
  }, [api, base, onError, page.steps, query]);

  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    setDetail(null);
    if (!selectedId) return;
    let current = true;
    api.get<MemoryHistoryStepDetail>(`${base}/${selectedId}${query()}`)
      .then((response) => { if (current) setDetail(response); })
      .catch((error) => { if (current) onError(message(error)); });
    return () => { current = false; };
  }, [api, base, onError, query, selectedId]);

  return { ...page, loading, selectedId, select: setSelectedId, detail, loadMore, reload };
}
