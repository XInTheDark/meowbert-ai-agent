import type { GoogleDriveAncestry } from "./google-drive-ancestry.js";
import { chunk, listDriveFiles, type DriveItem, type DriveRequestContext } from "./google-drive-folder-query.js";
import { SEARCH_ITEM_FIELDS, toSearchItem, type GoogleDriveFolderSearchItem, type GoogleDriveSearchPass } from "./google-drive-search-items.js";
import type { SearchDeadline } from "./search-deadline.js";

// Searches the whole drive and keeps the hits that lie under the searched folder. Used when
// the folder tree is too large to walk: the cost follows the number of hits, not the tree.
// Hits are checked a few at a time, in Drive's order, so the search can stop at its limit or
// deadline without checking the rest.
const WIDE_SEARCH_PAGE_SIZE = 100;
const WIDE_SEARCH_MAX_PAGES = 50;
const ANCESTRY_CHECK_BATCH_SIZE = 16;

// The searched folder is level 1, its direct subfolders level 2, matching the depth setting.
function folderLevel(folderPath: string): number {
  return folderPath === "" ? 1 : folderPath.split("/").length + 1;
}

interface WideSearchProgress {
  items: GoogleDriveFolderSearchItem[];
  // Hits whose folders have been checked; false until the first batch is done.
  started: boolean;
  timeLimitReached: boolean;
}

async function keepHitsUnderFolder(files: DriveItem[], progress: WideSearchProgress, input: {
  ancestry: GoogleDriveAncestry;
  limit: number;
  depth: number;
  deadline: SearchDeadline;
}): Promise<void> {
  for (const batch of chunk(files, ANCESTRY_CHECK_BATCH_SIZE)) {
    if (progress.items.length >= input.limit) return;
    if (progress.started && input.deadline.expired()) {
      progress.timeLimitReached = true;
      return;
    }
    const folderPaths = await input.ancestry.resolveFolderPaths(batch.flatMap((file) => file.parents?.[0] ?? []));
    progress.started = true;
    for (const file of batch) {
      const parentPath = folderPaths.get(file.parents?.[0] ?? "") ?? null;
      const withinDepth = parentPath !== null && (input.depth === 0 || folderLevel(parentPath) <= input.depth);
      const item = toSearchItem(file, withinDepth ? parentPath : null);
      if (item) progress.items.push(item);
    }
  }
}

export async function searchGoogleDriveWide(context: DriveRequestContext, input: {
  ancestry: GoogleDriveAncestry;
  clauses: string[];
  orderBy: string | null;
  limit: number;
  depth: number;
  deadline: SearchDeadline;
}): Promise<GoogleDriveSearchPass> {
  const progress: WideSearchProgress = { items: [], started: false, timeLimitReached: false };
  let pageToken: string | null = null;
  let incompleteSearch = false;
  let pages = 0;
  do {
    const page = await listDriveFiles(context, {
      q: input.clauses.join(" and "),
      fields: SEARCH_ITEM_FIELDS,
      pageSize: WIDE_SEARCH_PAGE_SIZE,
      orderBy: input.orderBy,
      pageToken
    });
    pages += 1;
    incompleteSearch ||= page.incompleteSearch;
    await keepHitsUnderFolder(page.files, progress, input);
    pageToken = page.nextPageToken;
  } while (pageToken && !progress.timeLimitReached && progress.items.length < input.limit && pages < WIDE_SEARCH_MAX_PAGES);
  return {
    items: progress.items.slice(0, input.limit),
    hasMore: pageToken !== null || progress.timeLimitReached || progress.items.length > input.limit,
    incompleteSearch,
    timeLimitReached: progress.timeLimitReached
  };
}
