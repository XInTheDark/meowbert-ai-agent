import {
  DRIVE_REQUEST_CONCURRENCY,
  PARENT_CLAUSE_BATCH_SIZE,
  buildParentsClause,
  chunk,
  listDriveFiles,
  type DriveItem,
  type DriveRequestContext
} from "./google-drive-folder-query.js";
import { SEARCH_ITEM_FIELDS, toSearchItem, type GoogleDriveFolderSearchItem, type GoogleDriveSearchPass } from "./google-drive-search-items.js";
import type { SearchDeadline } from "./search-deadline.js";

// Searches a known set of folders. Drive matches only direct parents, so the folders are
// queried with batched `'<id>' in parents` clauses.
function parentPathOf(item: DriveItem, folderPaths: Map<string, string>): string | null {
  const parentId = item.parents?.find((id) => folderPaths.has(id));
  return parentId === undefined ? null : folderPaths.get(parentId) ?? "";
}

async function searchFolderBatch(context: DriveRequestContext, input: {
  folderIds: string[];
  folderPaths: Map<string, string>;
  clauses: string[];
  orderBy: string | null;
  limit: number;
}): Promise<GoogleDriveSearchPass> {
  const items: GoogleDriveFolderSearchItem[] = [];
  let pageToken: string | null = null;
  let incompleteSearch = false;
  do {
    const page = await listDriveFiles(context, {
      q: [...input.clauses, buildParentsClause(input.folderIds)].join(" and "),
      fields: SEARCH_ITEM_FIELDS,
      pageSize: Math.min(Math.max(input.limit - items.length, 1), 1000),
      orderBy: input.orderBy,
      pageToken
    });
    incompleteSearch ||= page.incompleteSearch;
    items.push(...page.files.flatMap((file) => toSearchItem(file, parentPathOf(file, input.folderPaths)) ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken && items.length < input.limit);
  return { items: items.slice(0, input.limit), hasMore: pageToken !== null || items.length > input.limit, incompleteSearch, timeLimitReached: false };
}

// Batches run in parallel waves. Relevance results keep batch order and stop once the limit
// is filled; ordered results need every batch, then are merged and sorted. The first wave
// always runs; later ones only while the deadline allows.
export async function searchGoogleDriveFolderBatches(context: DriveRequestContext, input: {
  folderPaths: Map<string, string>;
  clauses: string[];
  orderBy: string | null;
  limit: number;
  deadline: SearchDeadline;
}): Promise<GoogleDriveSearchPass> {
  const batches = chunk([...input.folderPaths.keys()], PARENT_CLAUSE_BATCH_SIZE);
  const merged: GoogleDriveSearchPass = { items: [], hasMore: false, incompleteSearch: false, timeLimitReached: false };
  for (let index = 0; index < batches.length; index += DRIVE_REQUEST_CONCURRENCY) {
    if (!input.orderBy && merged.items.length >= input.limit) {
      merged.hasMore = true;
      break;
    }
    if (index > 0 && input.deadline.expired()) {
      merged.timeLimitReached = true;
      break;
    }
    const remaining = input.orderBy ? input.limit : input.limit - merged.items.length;
    const wave = await Promise.all(batches.slice(index, index + DRIVE_REQUEST_CONCURRENCY).map((folderIds) => searchFolderBatch(context, {
      folderIds,
      folderPaths: input.folderPaths,
      clauses: input.clauses,
      orderBy: input.orderBy,
      limit: remaining
    })));
    for (const batch of wave) {
      merged.items.push(...batch.items);
      merged.hasMore ||= batch.hasMore;
      merged.incompleteSearch ||= batch.incompleteSearch;
    }
  }
  return merged;
}
