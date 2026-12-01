import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryRecord, MemoryRecordScope, MemoryRecordType } from "@meowbert/shared/memory-records";
import type { ApiClient } from "../../../lib/api";

// Where a record lives, as the API takes it.
export interface MemoryRecordLocation {
  scope: MemoryRecordScope;
  projectId: string | null;
  taskId: string | null;
  key: string;
}

export interface MemoryRecordFields {
  type: MemoryRecordType | null;
  value: string | null;
  pinned: boolean | null;
  link: string | null;
}

export function recordLocation(record: MemoryRecord): MemoryRecordLocation {
  return { scope: record.scope, projectId: record.projectId, taskId: record.taskId, key: record.key };
}

export function useMemoryRecords(input: {
  api: ApiClient;
  workspaceId: string | null;
  projectId: string | null;
  includeInactive: boolean;
  onError: (message: string) => void;
}) {
  const { api, workspaceId, projectId, includeInactive, onError } = input;
  const [records, setRecords] = useState<MemoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const basePath = workspaceId ? `/api/workspaces/${workspaceId}/memory/records` : null;
  // Only the latest load may update the list, so switching filters quickly can't show stale records.
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const loadId = ++latestLoad.current;
    if (!basePath) {
      setRecords([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const params = new URLSearchParams({ includeInactive: String(includeInactive) });
      if (projectId) params.set("projectId", projectId);
      const response = await api.get<{ records: MemoryRecord[] }>(`${basePath}?${params.toString()}`);
      if (loadId === latestLoad.current) setRecords(response.records);
    } catch (error) {
      if (loadId === latestLoad.current) onError(error instanceof Error ? error.message : "Unable to load Memory records.");
    } finally {
      if (loadId === latestLoad.current) setLoading(false);
    }
  }, [api, basePath, includeInactive, onError, projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Returns whether the change was saved, so an editor knows whether to close.
  const save = useCallback(async (location: MemoryRecordLocation, fields: MemoryRecordFields): Promise<boolean> => {
    if (!basePath) return false;
    try {
      await api.put(basePath, { ...location, ...fields, sourceDetail: null });
      await load();
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to save the record.");
      return false;
    }
  }, [api, basePath, load, onError]);

  const retire = useCallback(async (location: MemoryRecordLocation, reason: string): Promise<boolean> => {
    if (!basePath) return false;
    try {
      await api.post(`${basePath}/retire`, { ...location, reason });
      await load();
      return true;
    } catch (error) {
      onError(error instanceof Error ? error.message : "Unable to retire the record.");
      return false;
    }
  }, [api, basePath, load, onError]);

  return { records, loading, save, retire };
}
