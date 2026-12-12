import type {
  LiveSyncFolderSearchFileType,
  LiveSyncFolderSearchMatch,
  LiveSyncFolderSearchOrder
} from "@meowbert/shared/live-sync-folder-search";
import {
  FOLDER_MIME_TYPE,
  effectiveMimeType,
  joinRelativePath,
  quoteDriveLiteral,
  toMountedEntryName,
  type DriveItem
} from "./google-drive-folder-query.js";

// What a folder search asks Drive for and how a Drive file becomes a search result.
export const SEARCH_ITEM_FIELDS = "id,name,mimeType,size,modifiedTime,createdTime,webViewLink,parents,trashed,shortcutDetails";

export interface GoogleDriveFolderSearchFilters {
  query: string | null;
  match: LiveSyncFolderSearchMatch;
  fileTypes: LiveSyncFolderSearchFileType[];
  modifiedAfter: string | null;
  modifiedBefore: string | null;
  extraQuery: string | null;
  orderBy: LiveSyncFolderSearchOrder;
  limit: number;
}

export interface GoogleDriveFolderSearchItem {
  id: string;
  name: string;
  path: string;
  kind: "file" | "folder";
  mimeType: string | null;
  sizeBytes: number | null;
  modifiedAt: string | null;
  createdAt: string | null;
  webUrl: string | null;
}

export interface GoogleDriveFolderSearchResult {
  items: GoogleDriveFolderSearchItem[];
  hasMore: boolean;
  searchedFolderCount: number;
  // Only part of the folder tree was searched.
  folderLimitReached: boolean;
  // The search stopped early because it ran out of time.
  timeLimitReached: boolean;
  incompleteSearch: boolean;
}

export interface GoogleDriveSearchPass {
  items: GoogleDriveFolderSearchItem[];
  hasMore: boolean;
  incompleteSearch: boolean;
  // The pass stopped because the search ran out of time.
  timeLimitReached: boolean;
}

const FILE_TYPE_CLAUSES: Record<LiveSyncFolderSearchFileType, string> = {
  folder: `mimeType = '${FOLDER_MIME_TYPE}'`,
  document: "mimeType = 'application/vnd.google-apps.document'",
  spreadsheet: "mimeType = 'application/vnd.google-apps.spreadsheet'",
  presentation: "mimeType = 'application/vnd.google-apps.presentation'",
  form: "mimeType = 'application/vnd.google-apps.form'",
  drawing: "mimeType = 'application/vnd.google-apps.drawing'",
  pdf: "mimeType = 'application/pdf'",
  image: "mimeType contains 'image/'",
  video: "mimeType contains 'video/'",
  audio: "mimeType contains 'audio/'",
  text: "mimeType contains 'text/'"
};

export const DRIVE_ORDER_BY: Record<Exclude<LiveSyncFolderSearchOrder, "relevance">, string> = {
  modified_desc: "modifiedTime desc",
  modified_asc: "modifiedTime",
  created_desc: "createdTime desc",
  name: "name_natural"
};

function buildTextClause(query: string, match: LiveSyncFolderSearchMatch): string {
  if (match === "exact_name") return `name = ${quoteDriveLiteral(query)}`;
  if (match === "name") return `name contains ${quoteDriveLiteral(query)}`;
  return `fullText contains ${quoteDriveLiteral(query)}`;
}

export function buildSearchClauses(filters: GoogleDriveFolderSearchFilters): string[] {
  const clauses = ["trashed = false"];
  if (filters.query) clauses.push(buildTextClause(filters.query, filters.match));
  if (filters.fileTypes.length > 0) {
    clauses.push(`(${filters.fileTypes.map((type) => FILE_TYPE_CLAUSES[type]).join(" or ")})`);
  }
  if (filters.modifiedAfter) clauses.push(`modifiedTime > ${quoteDriveLiteral(filters.modifiedAfter)}`);
  if (filters.modifiedBefore) clauses.push(`modifiedTime < ${quoteDriveLiteral(filters.modifiedBefore)}`);
  if (filters.extraQuery) clauses.push(`(${filters.extraQuery})`);
  return clauses;
}

function parseSize(value: string | undefined): number | null {
  const parsed = value ? Number.parseInt(value, 10) : Number.NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

// parentPath is the containing folder's path relative to the searched folder, or null when the
// item is outside it. Results are re-checked this way so a crafted extra query cannot widen the scope.
export function toSearchItem(item: DriveItem, parentPath: string | null): GoogleDriveFolderSearchItem | null {
  if (!item.id || !item.name || parentPath === null || item.trashed === true) {
    return null;
  }
  return {
    id: item.id,
    name: item.name,
    path: joinRelativePath(parentPath, toMountedEntryName(item)),
    kind: effectiveMimeType(item) === FOLDER_MIME_TYPE ? "folder" : "file",
    mimeType: item.mimeType ?? null,
    sizeBytes: parseSize(item.size),
    modifiedAt: item.modifiedTime ?? null,
    createdAt: item.createdTime ?? null,
    webUrl: item.webViewLink ?? null
  };
}

export function compareSearchItems(order: LiveSyncFolderSearchOrder) {
  return (left: GoogleDriveFolderSearchItem, right: GoogleDriveFolderSearchItem): number => {
    if (order === "name") return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" });
    const field = order === "created_desc" ? "createdAt" : "modifiedAt";
    const difference = Date.parse(left[field] ?? "") - Date.parse(right[field] ?? "");
    const ascending = Number.isNaN(difference) ? 0 : difference;
    return order === "modified_asc" ? ascending : -ascending;
  };
}

// Whether the filters narrow the results at all. Without one, a search lists every file.
export function hasNarrowingFilter(filters: GoogleDriveFolderSearchFilters): boolean {
  return Boolean(filters.query || filters.fileTypes.length > 0 || filters.modifiedAfter || filters.modifiedBefore || filters.extraQuery);
}
