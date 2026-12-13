import { LIVE_SYNC_FOLDER_SEARCH_DEFAULT_TIMEOUT_SECONDS } from "@meowbert/shared/live-sync-folder-search";
import { SourceFileLinkActionError } from "./provider-errors.js";
import { buildGoogleDriveResourceKeyHeader, decodeGoogleDriveItemReference } from "../sources/google-drive-item-reference.js";
import { createGoogleDriveAncestry } from "./google-drive-ancestry.js";
import { searchGoogleDriveFolderBatches } from "./google-drive-folder-batch-search.js";
import {
  DRIVE_ORDER_BY,
  buildSearchClauses,
  compareSearchItems,
  hasNarrowingFilter,
  type GoogleDriveFolderSearchFilters,
  type GoogleDriveFolderSearchResult
} from "./google-drive-search-items.js";
import { getGoogleDriveSubtreeFolders } from "./google-drive-subtree-folders.js";
import { searchGoogleDriveWide } from "./google-drive-wide-search.js";
import { createSearchDeadline, shareOfDeadline } from "./search-deadline.js";

export type {
  GoogleDriveFolderSearchFilters,
  GoogleDriveFolderSearchItem,
  GoogleDriveFolderSearchResult
} from "./google-drive-search-items.js";

// The folder walk may use this share of the search's time; the rest is for the search itself.
const FOLDER_WALK_TIME_SHARE = 0.75;

// Searches a folder and everything under it. The folder tree is walked first and its folders
// searched directly. A tree too large to walk in the time given is searched drive-wide
// instead, keeping the hits that lie under the folder.
export async function searchGoogleDriveFolderSubtree(input: {
  accessToken: string;
  cacheScope: string;
  rootItemId: string;
  subfolder: string | null;
  depth: number;
  filters: GoogleDriveFolderSearchFilters;
  timeoutSeconds?: number;
}): Promise<GoogleDriveFolderSearchResult> {
  const { filters } = input;
  if (filters.query && filters.match === "full_text" && filters.orderBy !== "relevance") {
    throw new SourceFileLinkActionError("Google Drive only sorts full-text results by relevance. Use order_by relevance, or match by name.");
  }
  const deadline = createSearchDeadline((input.timeoutSeconds ?? LIVE_SYNC_FOLDER_SEARCH_DEFAULT_TIMEOUT_SECONDS) * 1000);
  const rootReference = decodeGoogleDriveItemReference(input.rootItemId);
  const context = { accessToken: input.accessToken, headers: buildGoogleDriveResourceKeyHeader(rootReference) };
  const walk = await getGoogleDriveSubtreeFolders(context, {
    cacheScope: input.cacheScope,
    rootFolderId: rootReference.itemId,
    subfolder: input.subfolder,
    depth: input.depth,
    deadline: shareOfDeadline(deadline, FOLDER_WALK_TIME_SHARE)
  });

  const walkedWholeTree = !walk.limitReached && !walk.timeLimitReached;
  const searchWide = !walkedWholeTree && hasNarrowingFilter(filters);
  const orderBy = filters.orderBy === "relevance" ? null : DRIVE_ORDER_BY[filters.orderBy];
  const search = { clauses: buildSearchClauses(filters), orderBy, limit: filters.limit, deadline };
  const pass = searchWide
    ? await searchGoogleDriveWide(context, { ...search, depth: input.depth, ancestry: createGoogleDriveAncestry(context, walk.folderPaths) })
    : await searchGoogleDriveFolderBatches(context, { ...search, folderPaths: walk.folderPaths });
  if (orderBy && !searchWide) {
    pass.items.sort(compareSearchItems(filters.orderBy));
  }
  return {
    items: pass.items.slice(0, filters.limit),
    hasMore: pass.hasMore || pass.items.length > filters.limit,
    searchedFolderCount: walk.folderPaths.size,
    folderLimitReached: !walkedWholeTree && !searchWide,
    timeLimitReached: pass.timeLimitReached,
    incompleteSearch: pass.incompleteSearch
  };
}
