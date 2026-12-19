import { useCallback, useEffect, useState } from "react";
import { buildHostFolderEntryPath } from "@meowbert/shared/host-folders";
import type { ApiClient } from "../../../lib/api";
import type { HostFolderLink, ProjectFileEntry, ProjectFileListResponse } from "../../../lib/types";
import { buildProjectContextPath } from "../../../lib/utils";
import { stripContextPrefix } from "./contextPaths";

interface UseProjectContextListingOptions {
  api: ApiClient;
  projectId: string | null;
  setError: (error: string | null) => void;
  onLoadStart: () => void;
}

function hostFolderToEntry(link: HostFolderLink): ProjectFileEntry {
  return {
    name: link.name,
    relativePath: buildHostFolderEntryPath(link.id),
    kind: "directory",
    sizeBytes: null,
    createdAt: link.createdAt,
    modifiedAt: null,
    hostFolder: link
  };
}

// Lists a folder inside the project's context. A context folder that doesn't exist yet is shown empty.
export function useProjectContextListing(options: UseProjectContextListingOptions) {
  const { api, projectId, setError, onLoadStart } = options;
  const [cwd, setCwd] = useState("");
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<ProjectFileEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [requestedPath, setRequestedPath] = useState("");

  // Another project's context must not stay on screen when the new one fails to load.
  useEffect(() => {
    setCwd("");
    setParentPath(null);
    setEntries([]);
    setLoadError(null);
  }, [projectId]);

  const loadEntries = useCallback(async (nextPath = ""): Promise<void> => {
    if (!projectId) {
      return;
    }
    setIsLoading(true);
    setRequestedPath(nextPath);
    setLoadError(null);
    setError(null);
    onLoadStart();
    const hostFoldersPromise = nextPath === ""
      ? api.get<{ items?: unknown[] }>(`/api/projects/${projectId}/host-folders`)
          .then((response) => (Array.isArray(response?.items)
            ? response.items.filter((item): item is HostFolderLink => (
                Boolean(item)
                && typeof item === "object"
                && typeof (item as Partial<HostFolderLink>).id === "string"
                && typeof (item as Partial<HostFolderLink>).hostPath === "string"
                && typeof (item as Partial<HostFolderLink>).deviceId === "string"
              ))
            : []))
          .catch(() => [] as HostFolderLink[])
      : Promise.resolve([] as HostFolderLink[]);
    try {
      const [response, hostFolders] = await Promise.all([
        api.get<ProjectFileListResponse>(
          `/api/projects/${projectId}/files?path=${encodeURIComponent(buildProjectContextPath(nextPath))}`
        ),
        hostFoldersPromise
      ]);
      setCwd(stripContextPrefix(response.cwd));
      setParentPath(response.parentPath ? stripContextPrefix(response.parentPath) : null);
      setEntries([...hostFolders.map(hostFolderToEntry), ...response.items]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message === "Directory not found") {
        const hostFolders = await hostFoldersPromise;
        setCwd(nextPath);
        setParentPath(nextPath ? nextPath.split("/").slice(0, -1).join("/") || "" : null);
        setEntries(hostFolders.map(hostFolderToEntry));
        return;
      }
      setLoadError(message);
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [api, onLoadStart, projectId, setError]);

  const removeEntries = useCallback((deletedPaths: string[]) => {
    setEntries((current) => current.filter((entry) => !deletedPaths.some((deletedPath) => (
      entry.relativePath === deletedPath || entry.relativePath.startsWith(`${deletedPath}/`)
    ))));
  }, []);

  const setEntryNote = useCallback((relativePath: string, note: string | null) => {
    setEntries((current) => current.map((entry) => (entry.relativePath === relativePath ? { ...entry, note } : entry)));
  }, []);

  return { cwd, parentPath, entries, isLoading, loadError, requestedPath, loadEntries, removeEntries, setEntryNote };
}

export type ProjectContextListing = ReturnType<typeof useProjectContextListing>;
