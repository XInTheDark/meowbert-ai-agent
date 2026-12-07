import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api";
import type {
  SourceBrowseResponse,
  SourceFileEntry,
  SourcePathResponse,
  SourceSearchResponse,
  WorkspaceSourceSummary
} from "../../sources/sourceTypes";
import type { SourceBreadcrumbItem } from "./SourceFilePickerPathRibbon";
import type { SourcePickerMode, SourcePickerSortColumn } from "./sourceFilePickerEntries";
import { defaultSourceLookupMode, type SourceLookupMode } from "./sourcePickerLookup";
import type { PickerSort } from "./usePickerSort";

interface UseSourcePickerListingInput {
  api: ApiClient;
  workspaceId: string | null;
  source: WorkspaceSourceSummary | null;
  isOpen: boolean;
  sort: PickerSort<SourcePickerSortColumn>;
  /** Clears the selection whenever a new listing starts loading. */
  resetSelection: () => void;
  /** Resets picker state outside the listing when the picker opens or the source changes. */
  onOpen: () => void;
}

function readErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nextBreadcrumbsAfterBrowse(
  previous: SourceBreadcrumbItem[],
  folderId: string,
  folderName: string
): SourceBreadcrumbItem[] {
  const index = previous.findIndex((breadcrumb) => breadcrumb.id === folderId);
  if (index >= 0) {
    return previous.slice(0, index + 1);
  }
  return [{ id: folderId, name: folderName }];
}

/**
 * What the source picker lists: a browsed folder with its breadcrumbs, or the results of a search
 * or path lookup, plus the loading and error state of that listing.
 */
export function useSourcePickerListing(input: UseSourcePickerListingInput) {
  const { api, isOpen, resetSelection, sort, source, workspaceId } = input;
  const { resetSort, setSortColumn, setSortDirection } = sort;
  const [mode, setMode] = useState<SourcePickerMode>("browse");
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [currentFolderName, setCurrentFolderName] = useState<string>("Root");
  const [parentFolderId, setParentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<SourceBreadcrumbItem[]>([]);
  const [browseItems, setBrowseItems] = useState<SourceFileEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchItems, setSearchItems] = useState<SourceFileEntry[]>([]);
  const [lookupMode, setLookupMode] = useState<SourceLookupMode>(defaultSourceLookupMode(source));
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);

  const startListingLoad = useCallback(() => {
    setIsLoadingList(true);
    setError(null);
    setStatusText(null);
    resetSelection();
  }, [resetSelection]);

  const loadBrowse = useCallback(async (folderId: string | null, nextBreadcrumbs?: SourceBreadcrumbItem[]) => {
    if (!workspaceId || !source) {
      return;
    }

    startListingLoad();
    try {
      const query = new URLSearchParams();
      if (folderId) {
        query.set("folderId", folderId);
      }

      const response = await api.get<SourceBrowseResponse>(
        `/api/workspaces/${workspaceId}/sources/${source.id}/browse${query.toString() ? `?${query.toString()}` : ""}`
      );
      setMode("browse");
      setCurrentFolderId(response.folder.id);
      setCurrentFolderName(response.folder.name);
      setParentFolderId(response.folder.parentId);
      setBrowseItems(response.items);
      setSearchItems([]);

      if (nextBreadcrumbs) {
        setBreadcrumbs(nextBreadcrumbs);
      } else if (!folderId) {
        setBreadcrumbs([{ id: null, name: response.folder.name || source.name }]);
      } else {
        setBreadcrumbs((previous) => nextBreadcrumbsAfterBrowse(previous, folderId, response.folder.name));
      }
    } catch (loadError) {
      setError(readErrorMessage(loadError));
    } finally {
      setIsLoadingList(false);
    }
  }, [api, source, startListingLoad, workspaceId]);

  const runLookup = useCallback(async () => {
    if (!workspaceId || !source) {
      return;
    }

    const trimmedQuery = searchQuery.trim();
    if (!trimmedQuery) {
      resetSort();
      await loadBrowse(currentFolderId);
      return;
    }

    startListingLoad();
    try {
      const query = new URLSearchParams(lookupMode === "path" ? { path: trimmedQuery } : { q: trimmedQuery });
      if (currentFolderId) {
        query.set("folderId", currentFolderId);
      }

      const response = await api.get<SourceSearchResponse | SourcePathResponse>(
        `/api/workspaces/${workspaceId}/sources/${source.id}/${lookupMode === "path" ? "path" : "search"}?${query.toString()}`
      );
      setMode("search");
      setSearchItems(response.items);
      setSortColumn(lookupMode === "path" ? "name" : "relevance");
      setSortDirection("asc");
    } catch (loadError) {
      setError(readErrorMessage(loadError));
    } finally {
      setIsLoadingList(false);
    }
  }, [api, currentFolderId, loadBrowse, lookupMode, resetSort, searchQuery, source, startListingLoad, workspaceId]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    resetSort();
    setSearchQuery("");
    setLookupMode(defaultSourceLookupMode(source));
    input.onOpen();
    setBreadcrumbs([]);
    void loadBrowse(null);
  }, [loadBrowse, isOpen, source?.id]);

  return {
    mode,
    currentFolderId,
    currentFolderName,
    parentFolderId,
    breadcrumbs,
    visibleSourceItems: mode === "browse" ? browseItems : searchItems,
    searchQuery,
    setSearchQuery,
    lookupMode,
    setLookupMode,
    isLoadingList,
    error,
    setError,
    statusText,
    setStatusText,
    loadBrowse,
    runLookup
  };
}

export type SourcePickerListing = ReturnType<typeof useSourcePickerListing>;
