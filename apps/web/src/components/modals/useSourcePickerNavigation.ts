import { useCallback, type FormEvent } from "react";
import type { SourceFileEntry, WorkspaceSourceSummary } from "../../sources/sourceTypes";
import type { SourceBreadcrumbItem } from "./SourceFilePickerPathRibbon";
import type { SourcePickerMode } from "./sourceFilePickerEntries";
import { isSourcePathOnly } from "./sourcePickerLookup";
import type { SourcePickerListing } from "./useSourcePickerListing";

function breadcrumbsForOpenedFolder(
  mode: SourcePickerMode,
  breadcrumbs: SourceBreadcrumbItem[],
  folder: SourceFileEntry
): SourceBreadcrumbItem[] {
  const openedFolder = { id: folder.id, name: folder.name };
  if (mode === "browse") {
    return [...breadcrumbs, openedFolder];
  }

  // A search result's display path names its ancestors, though without their ids.
  const segments = folder.displayPath?.split("/").map((segment) => segment.trim()).filter(Boolean) ?? [];
  if (segments.length > 1) {
    return [...segments.slice(0, -1).map((name) => ({ name })), openedFolder];
  }
  return [openedFolder];
}

/** Moving around the source: up, home, breadcrumbs, into folders, and between search and path lookup. */
export function useSourcePickerNavigation(input: {
  source: WorkspaceSourceSummary | null;
  listing: SourcePickerListing;
  resetSort: () => void;
}) {
  const { listing, resetSort, source } = input;
  const { breadcrumbs, currentFolderId, loadBrowse, mode, parentFolderId, runLookup, setLookupMode, setSearchQuery } = listing;

  const handleNavigateUp = useCallback(() => {
    const target = breadcrumbs[breadcrumbs.length - 2];
    if (target && target.id !== undefined) {
      void loadBrowse(target.id, breadcrumbs.slice(0, -1));
    } else {
      void loadBrowse(parentFolderId);
    }
  }, [breadcrumbs, loadBrowse, parentFolderId]);

  /** Leaves any search and browses `folderId` (the source root when null). */
  const browseFolder = useCallback((folderId: string | null, nextBreadcrumbs?: SourceBreadcrumbItem[]) => {
    setSearchQuery("");
    resetSort();
    void loadBrowse(folderId, nextBreadcrumbs);
  }, [loadBrowse, resetSort]);

  const handleBreadcrumbNavigate = useCallback((folderId: string | null, index?: number) => {
    browseFolder(folderId, index !== undefined ? breadcrumbs.slice(0, index + 1) : undefined);
  }, [breadcrumbs, browseFolder]);

  const openFolder = useCallback((folder: SourceFileEntry) => {
    browseFolder(folder.id, breadcrumbsForOpenedFolder(mode, breadcrumbs, folder));
  }, [breadcrumbs, browseFolder, mode]);

  const handleSearchSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void runLookup();
  }, [runLookup]);

  const handleLookupModeToggle = useCallback(() => {
    if (!source || isSourcePathOnly(source.provider)) {
      return;
    }
    setLookupMode((current) => current === "search" ? "path" : "search");
    setSearchQuery("");
    resetSort();
    if (mode === "search") {
      void loadBrowse(currentFolderId);
    }
  }, [currentFolderId, loadBrowse, mode, resetSort, source]);

  return {
    canNavigateUp: mode === "browse" && (parentFolderId !== null || breadcrumbs[breadcrumbs.length - 2]?.id !== undefined) && !listing.isLoadingList,
    handleNavigateUp,
    handleGoHome: () => browseFolder(null),
    returnToBrowse: () => browseFolder(currentFolderId),
    handleBreadcrumbNavigate,
    openFolder,
    handleSearchSubmit,
    handleLookupModeToggle
  };
}
