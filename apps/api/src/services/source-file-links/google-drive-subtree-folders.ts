import { SourceFileLinkActionError } from "./provider-errors.js";
import {
  DRIVE_REQUEST_CONCURRENCY,
  FOLDER_MIME_TYPE,
  PARENT_CLAUSE_BATCH_SIZE,
  SHORTCUT_MIME_TYPE,
  buildParentsClause,
  chunk,
  effectiveMimeType,
  joinRelativePath,
  listDriveFiles,
  quoteDriveLiteral,
  toMountedEntryName,
  type DriveItem,
  type DriveRequestContext
} from "./google-drive-folder-query.js";
import { UNLIMITED_SEARCH_DEADLINE, type SearchDeadline } from "./search-deadline.js";

// Drive has no "descendant of" query, so a subtree is expanded into folder IDs level by
// level with folder-only list calls, for as long as the caller's deadline allows. The result
// is cached briefly so repeat searches skip it.
export const MAX_SUBTREE_FOLDERS = 10_000;
const FOLDER_LIST_PAGE_SIZE = 1000;
const SUBTREE_CACHE_TTL_MS = 2 * 60 * 1000;
const SUBTREE_CACHE_MAX_ENTRIES = 200;
// Cached walks may hold this many folder paths in total, which bounds the cache's memory.
const SUBTREE_CACHE_MAX_FOLDERS = 100_000;

export interface GoogleDriveSubtreeFolders {
  startFolderId: string;
  // Folder ID -> path relative to the searched folder ("" for the folder itself).
  folderPaths: Map<string, string>;
  // The walk stopped at MAX_SUBTREE_FOLDERS, so deeper folders are missing.
  limitReached: boolean;
  // The walk ran out of time, so deeper folders are missing.
  timeLimitReached: boolean;
}

interface SubtreeCacheEntry {
  expiresAt: number;
  folderCount: number;
  value: Promise<GoogleDriveSubtreeFolders>;
}

const subtreeCache = new Map<string, SubtreeCacheEntry>();

const SUBFOLDER_LOOKUP_PAGE_SIZE = 20;

// The mount shows folder shortcuts as folders, so a path segment may be either; a shortcut resolves to its target.
function toFolderId(item: DriveItem): string | null {
  if (effectiveMimeType(item) !== FOLDER_MIME_TYPE) return null;
  return (item.mimeType === SHORTCUT_MIME_TYPE ? item.shortcutDetails?.targetId : item.id) ?? null;
}

export async function resolveSubfolderId(context: DriveRequestContext, rootFolderId: string, subfolder: string | null): Promise<string> {
  const segments = (subfolder ?? "").split("/").map((segment) => segment.trim()).filter(Boolean);
  let folderId = rootFolderId;
  for (const segment of segments) {
    const name = segment.replace(/／/g, "/");
    const page = await listDriveFiles(context, {
      q: `trashed = false and (mimeType = '${FOLDER_MIME_TYPE}' or mimeType = '${SHORTCUT_MIME_TYPE}') and name = ${quoteDriveLiteral(name)} and ${quoteDriveLiteral(folderId)} in parents`,
      fields: "id,name,mimeType,shortcutDetails",
      pageSize: SUBFOLDER_LOOKUP_PAGE_SIZE,
      orderBy: null,
      pageToken: null
    });
    const match = page.files.map(toFolderId).find((id): id is string => id !== null);
    if (!match) {
      throw new SourceFileLinkActionError(`Folder not found in Google Drive: ${segments.join("/")}`);
    }
    folderId = match;
  }
  return folderId;
}

async function listChildFolders(context: DriveRequestContext, parentIds: string[]): Promise<DriveItem[]> {
  const children: DriveItem[] = [];
  let pageToken: string | null = null;
  do {
    const page = await listDriveFiles(context, {
      q: `trashed = false and (mimeType = '${FOLDER_MIME_TYPE}' or mimeType = '${SHORTCUT_MIME_TYPE}') and ${buildParentsClause(parentIds)}`,
      fields: "id,name,mimeType,parents,shortcutDetails",
      pageSize: FOLDER_LIST_PAGE_SIZE,
      orderBy: null,
      pageToken
    });
    children.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return children;
}

async function listLevelChildFolders(context: DriveRequestContext, level: string[], deadline: SearchDeadline): Promise<{ children: DriveItem[]; timedOut: boolean }> {
  const batches = chunk(level, PARENT_CLAUSE_BATCH_SIZE);
  const children: DriveItem[] = [];
  for (let index = 0; index < batches.length; index += DRIVE_REQUEST_CONCURRENCY) {
    if (deadline.expired()) return { children, timedOut: true };
    const wave = batches.slice(index, index + DRIVE_REQUEST_CONCURRENCY);
    children.push(...(await Promise.all(wave.map((batch) => listChildFolders(context, batch)))).flat());
  }
  return { children, timedOut: false };
}

// depth 1 is the folder alone, 2 adds its direct subfolders, and 0 means no limit.
async function walkSubtreeFolders(context: DriveRequestContext, startFolderId: string, depth: number, deadline: SearchDeadline): Promise<GoogleDriveSubtreeFolders> {
  const folderPaths = new Map<string, string>([[startFolderId, ""]]);
  const result = (stop: { limitReached?: boolean; timeLimitReached?: boolean }): GoogleDriveSubtreeFolders => ({
    startFolderId,
    folderPaths,
    limitReached: stop.limitReached === true,
    timeLimitReached: stop.timeLimitReached === true
  });
  let level = [startFolderId];
  for (let levelDepth = 1; level.length > 0 && (depth === 0 || levelDepth < depth); levelDepth += 1) {
    const levelIds = new Set(level);
    const { children, timedOut } = await listLevelChildFolders(context, level, deadline);
    const nextLevel: string[] = [];
    for (const child of children) {
      const folderId = child.mimeType === SHORTCUT_MIME_TYPE ? child.shortcutDetails?.targetId : child.id;
      const parentId = child.parents?.find((id) => levelIds.has(id));
      if (!folderId || parentId === undefined || effectiveMimeType(child) !== FOLDER_MIME_TYPE || folderPaths.has(folderId)) {
        continue;
      }
      if (folderPaths.size >= MAX_SUBTREE_FOLDERS) {
        return result({ limitReached: true });
      }
      folderPaths.set(folderId, joinRelativePath(folderPaths.get(parentId) ?? "", toMountedEntryName(child)));
      nextLevel.push(folderId);
    }
    if (timedOut) return result({ timeLimitReached: true });
    level = nextLevel;
  }
  return result({});
}

function evictSubtreeCache(now: number): void {
  for (const [cachedKey, entry] of subtreeCache) {
    if (entry.expiresAt <= now) subtreeCache.delete(cachedKey);
  }
  const cachedFolders = () => [...subtreeCache.values()].reduce((total, entry) => total + entry.folderCount, 0);
  while (subtreeCache.size >= SUBTREE_CACHE_MAX_ENTRIES || cachedFolders() > SUBTREE_CACHE_MAX_FOLDERS) {
    const oldestKey = subtreeCache.keys().next().value;
    if (oldestKey === undefined) break;
    subtreeCache.delete(oldestKey);
  }
}

function rememberSubtree(key: string, value: Promise<GoogleDriveSubtreeFolders>): void {
  evictSubtreeCache(Date.now());
  const entry: SubtreeCacheEntry = { expiresAt: Date.now() + SUBTREE_CACHE_TTL_MS, folderCount: 0, value };
  subtreeCache.set(key, entry);
  const forget = () => {
    if (subtreeCache.get(key) === entry) subtreeCache.delete(key);
  };
  // A walk cut short by its deadline is not kept: a later search with more time should go further.
  value.then((walk) => {
    if (walk.timeLimitReached) return forget();
    entry.folderCount = walk.folderPaths.size;
    evictSubtreeCache(Date.now());
  }, forget);
}

export async function getGoogleDriveSubtreeFolders(context: DriveRequestContext, input: {
  cacheScope: string;
  rootFolderId: string;
  subfolder: string | null;
  depth: number;
  deadline?: SearchDeadline;
}): Promise<GoogleDriveSubtreeFolders> {
  const key = JSON.stringify([input.cacheScope, input.rootFolderId, input.subfolder ?? "", input.depth]);
  const cached = subtreeCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }
  const deadline = input.deadline ?? UNLIMITED_SEARCH_DEADLINE;
  const value = resolveSubfolderId(context, input.rootFolderId, input.subfolder)
    .then((startFolderId) => walkSubtreeFolders(context, startFolderId, input.depth, deadline));
  rememberSubtree(key, value);
  return value;
}

export function clearGoogleDriveSubtreeFolderCache(): void {
  subtreeCache.clear();
}
