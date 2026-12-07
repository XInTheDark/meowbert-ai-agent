import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api";
import type { EnvironmentFileEntry, EnvironmentFileListResponse } from "../../lib/types";

interface UseProjectFileListingInput {
  api: ApiClient;
  projectId: string | null;
  isOpen: boolean;
  /** Clears selection, preview and anything else tied to the folder being left. */
  onFolderLeave: () => void;
  /** Restores the default sort when the picker opens. */
  onOpen: () => void;
}

/**
 * The project folder the picker lists: its entries, path box and name filter, plus the status line.
 * Opening the picker or switching projects starts again from the project root.
 */
export function useProjectFileListing(input: UseProjectFileListingInput) {
  const { api, isOpen, onFolderLeave, onOpen, projectId } = input;
  const [cwd, setCwd] = useState("");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<EnvironmentFileEntry[]>([]);
  const [pathInput, setPathInput] = useState("/");
  const [nameFilter, setNameFilter] = useState("");
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);

  const loadFiles = useCallback(async (nextPath: string = "") => {
    if (!projectId) {
      return;
    }

    setIsLoadingList(true);
    setNameFilter("");
    setError(null);
    setStatusText(null);
    onFolderLeave();

    try {
      const query = `?path=${encodeURIComponent(nextPath)}`;
      const response = await api.get<EnvironmentFileListResponse>(
        `/api/projects/${projectId}/files${query}`
      );
      setCwd(response.cwd);
      setParentPath(response.parentPath);
      setEntries(response.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoadingList(false);
    }
  }, [api, projectId]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    onOpen();
    setError(null);
    setStatusText(null);
    setPathInput("/");
    void loadFiles("");
  }, [loadFiles, isOpen, projectId]);

  useEffect(() => {
    setPathInput(`/${cwd}`);
  }, [cwd]);

  return {
    cwd,
    parentPath,
    entries,
    pathInput,
    setPathInput,
    nameFilter,
    setNameFilter,
    isLoadingList,
    error,
    setError,
    statusText,
    setStatusText,
    loadFiles
  };
}

export type ProjectFileListing = ReturnType<typeof useProjectFileListing>;
