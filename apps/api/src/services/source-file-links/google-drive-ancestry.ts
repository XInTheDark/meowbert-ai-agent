import { buildSourceBearerHeaders } from "../sources/provider-http.js";
import { isPlainObject } from "../sources/provider-http.js";
import { fetchGoogleDriveWithRetry } from "./google-drive-remote.js";
import {
  FOLDER_MIME_TYPE,
  GOOGLE_DRIVE_API_BASE_URL,
  joinRelativePath,
  mapInWaves,
  toMountedEntryName,
  type DriveItem,
  type DriveRequestContext
} from "./google-drive-folder-query.js";

// Decides whether a folder found by a drive-wide search lies under the searched folder, by
// climbing its parents until a folder already known to be inside or outside is reached.
// Folders reached only through a shortcut have their real parent elsewhere, so they count as
// outside unless the folder walk already found them.
const MAX_ANCESTRY_DEPTH = 64;

export interface GoogleDriveAncestry {
  // Resolves each folder ID to its path relative to the searched folder, or null when outside it.
  resolveFolderPaths(folderIds: string[]): Promise<Map<string, string | null>>;
}

async function getDriveFolder(context: DriveRequestContext, folderId: string): Promise<DriveItem | null> {
  const url = new URL(`${GOOGLE_DRIVE_API_BASE_URL}/files/${encodeURIComponent(folderId)}`);
  url.searchParams.set("fields", "id,name,mimeType,parents,trashed");
  url.searchParams.set("supportsAllDrives", "true");
  const { response, payload } = await fetchGoogleDriveWithRetry({
    execute: () => fetch(url, { headers: buildSourceBearerHeaders(context.accessToken, context.headers) }),
    maxAttempts: 3
  });
  // A parent this account cannot read is outside anything it could have linked or mounted.
  if (!response.ok || !isPlainObject(payload)) return null;
  return payload as DriveItem;
}

export function createGoogleDriveAncestry(context: DriveRequestContext, knownFolderPaths: Map<string, string>): GoogleDriveAncestry {
  const resolved = new Map<string, Promise<string | null>>(
    [...knownFolderPaths].map(([folderId, folderPath]) => [folderId, Promise.resolve(folderPath)])
  );

  const resolve = (folderId: string, depth: number): Promise<string | null> => {
    const known = resolved.get(folderId);
    if (known) return known;
    const pending = climb(folderId, depth);
    resolved.set(folderId, pending);
    return pending;
  };

  const climb = async (folderId: string, depth: number): Promise<string | null> => {
    if (depth >= MAX_ANCESTRY_DEPTH) return null;
    const folder = await getDriveFolder(context, folderId);
    const parentId = folder?.parents?.[0];
    if (!folder || folder.trashed === true || folder.mimeType !== FOLDER_MIME_TYPE || !parentId) return null;
    const parentPath = await resolve(parentId, depth + 1);
    return parentPath === null ? null : joinRelativePath(parentPath, toMountedEntryName(folder));
  };

  return {
    async resolveFolderPaths(folderIds) {
      const unique = [...new Set(folderIds)];
      const paths = await mapInWaves(unique, (folderId) => resolve(folderId, 0));
      return new Map(unique.map((folderId, index) => [folderId, paths[index] ?? null]));
    }
  };
}
