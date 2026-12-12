import path from "node:path";
import { normalizeWorkspaceFileHost } from "@meowbert/shared";
import {
  findStorageBackendById,
  resolveEnvironmentStorageRootForBackend,
  resolveWorkspaceStorageRootForBackend,
  type StorageBackendConfig
} from "@meowbert/shared/storage-backends";
import { backendRoot } from "@meowbert/shared/memory-history";
import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import { resolveStorageDriveAccess } from "../storage/storage-drive-access.js";
import {
  searchGoogleDriveFolderSubtree,
  type GoogleDriveFolderSearchFilters,
  type GoogleDriveFolderSearchResult
} from "./google-drive-folder-search.js";
import { SourceFileLinkActionError } from "./provider-errors.js";

// Searches a folder of the task's own workspace or project files, for workspaces whose storage
// is a Google Drive remote. Paths are only compared as text here: nothing touches the mount.
interface TaskStorageRoots {
  backend: StorageBackendConfig;
  workspaceRoot: string;
  projectRoot: string;
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

async function loadTaskStorageRoots(taskId: string): Promise<TaskStorageRoots> {
  const result = await query<{
    workspace_id: string;
    environment_id: string;
    workspace_root_path: string | null;
    environment_root_path: string | null;
    storage_backend_id: string | null;
    file_host: unknown;
  }>(
    `SELECT t.workspace_id, t.environment_id, w.root_path AS workspace_root_path, e.root_path AS environment_root_path,
            w.storage_backend_id, w.file_host
       FROM tasks t
       JOIN workspaces w ON w.id = t.workspace_id
       JOIN environments e ON e.id = t.environment_id
      WHERE t.id = $1`,
    [taskId]
  );
  const row = result.rows[0];
  if (!row) throw new Error("Task not found.");
  const backend = normalizeWorkspaceFileHost(row.file_host, row.storage_backend_id ?? undefined).kind === "device"
    ? null
    : findStorageBackendById(config.storage, row.storage_backend_id ?? config.storage.defaultWorkspaceBackendId);
  if (!backend) {
    throw new SourceFileLinkActionError("Folder search is only available for linked Google Drive folders, or when this workspace's files are stored on Google Drive.");
  }
  const absolute = (value: string | null) => (value && path.isAbsolute(value) ? path.resolve(value) : null);
  return {
    backend,
    workspaceRoot: absolute(row.workspace_root_path) ?? resolveWorkspaceStorageRootForBackend(backend, row.workspace_id),
    projectRoot: absolute(row.environment_root_path)
      ?? resolveEnvironmentStorageRootForBackend(backend, row.workspace_id, row.environment_id)
  };
}

// The folder's path inside the Drive remote, or an error when the task may not search it.
export function resolveStorageSearchFolder(roots: TaskStorageRoots, remotePath: string, requestedPath: string): { folder: string; remoteFolder: string } {
  if (!path.isAbsolute(requestedPath)) {
    throw new SourceFileLinkActionError("Give the folder's full path.");
  }
  const folder = path.resolve(requestedPath);
  if (!isInside(roots.workspaceRoot, folder) && !isInside(roots.projectRoot, folder)) {
    throw new SourceFileLinkActionError("The folder must be inside this task's workspace or project.");
  }
  const storageRoot = backendRoot(roots.backend);
  if (!isInside(storageRoot, folder)) {
    throw new SourceFileLinkActionError("That folder is not on the workspace's Google Drive storage.");
  }
  const relative = path.relative(storageRoot, folder).split(path.sep).join("/");
  return { folder, remoteFolder: [remotePath, relative].filter(Boolean).join("/") };
}

export async function searchTaskStorageFolder(input: {
  taskId: string;
  folderPath: string;
  depth: number;
  filters: GoogleDriveFolderSearchFilters;
  timeoutSeconds: number;
}): Promise<GoogleDriveFolderSearchResult & { folder: string }> {
  const roots = await loadTaskStorageRoots(input.taskId);
  const access = await resolveStorageDriveAccess(roots.backend);
  const { folder, remoteFolder } = resolveStorageSearchFolder(roots, access.remotePath, input.folderPath);
  const result = await searchGoogleDriveFolderSubtree({
    accessToken: access.accessToken,
    cacheScope: `storage:${roots.backend.id}`,
    rootItemId: access.rootFolderId,
    subfolder: remoteFolder || null,
    depth: input.depth,
    filters: input.filters,
    timeoutSeconds: input.timeoutSeconds
  });
  return {
    ...result,
    folder,
    items: result.items.map((item) => ({ ...item, path: path.join(folder, item.path) }))
  };
}
