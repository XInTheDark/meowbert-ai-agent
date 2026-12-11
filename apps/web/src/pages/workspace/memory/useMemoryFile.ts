import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryFileContent } from "@meowbert/shared/memory-history-types";
import type { ApiClient } from "../../../lib/api";

export function useMemoryFile(input: { api: ApiClient; workspaceId: string; projectId: string | null; path: string; onSaved: () => void }) {
  const { api, workspaceId, projectId, path, onSaved } = input;
  const [file, setFile] = useState<MemoryFileContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const latest = useRef(0);
  const base = `/api/workspaces/${workspaceId}/memory/files/content`;

  const reload = useCallback(async () => {
    const request = ++latest.current;
    setError(null);
    try {
      const params = new URLSearchParams({ path, ...(projectId ? { projectId } : {}) });
      const response = await api.get<{ file: MemoryFileContent }>(`${base}?${params.toString()}`);
      if (request === latest.current) setFile(response.file);
    } catch (loadError) {
      if (request === latest.current) setError(loadError instanceof Error ? loadError.message : "Unable to open this file.");
    }
  }, [api, base, path, projectId]);

  useEffect(() => {
    setFile(null);
    void reload();
  }, [reload]);

  // Returns whether the edit was saved, so the editor knows whether to close.
  const save = useCallback(async (content: string, baseHash: string): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      const response = await api.put<{ file: MemoryFileContent }>(base, { projectId, path, content, baseHash });
      setFile(response.file);
      onSaved();
      return true;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save this file.");
      return false;
    } finally {
      setSaving(false);
    }
  }, [api, base, onSaved, path, projectId]);

  return { file, error, saving, save, reload };
}
