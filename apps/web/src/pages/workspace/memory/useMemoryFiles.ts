import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryFileEntry } from "@meowbert/shared/memory-history-types";
import type { ApiClient } from "../../../lib/api";

export function useMemoryFiles(input: { api: ApiClient; workspaceId: string; projectId: string | null; enabled: boolean; onError: (message: string) => void }) {
  const { api, workspaceId, projectId, enabled, onError } = input;
  const [files, setFiles] = useState<MemoryFileEntry[]>([]);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    if (!enabled) {
      setFiles([]);
      return;
    }
    try {
      const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      const response = await api.get<{ files: MemoryFileEntry[] }>(`/api/workspaces/${workspaceId}/memory/files${query}`);
      if (request === latest.current) setFiles(response.files);
    } catch (error) {
      if (request === latest.current) onError(error instanceof Error ? error.message : "Unable to list Memory files.");
    }
  }, [api, enabled, onError, projectId, workspaceId]);

  useEffect(() => {
    setFiles([]);
    void reload();
  }, [reload]);

  return { files, reload };
}
