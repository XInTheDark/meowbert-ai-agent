import path from "node:path";
import { WORKSPACE_MEMORY_DIRNAME, DEFAULT_MEMORY_ENABLED } from "../memory.js";
import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { findStorageBackendById, resolveWorkspaceStorageRootForBackend, type NormalizedStorageConfig, type StorageBackendConfig } from "../storage-backends.js";
import { normalizeWorkspaceFileHost } from "../workspace-file-host.js";
import type { HistoryRepo } from "./git.js";
import { isOnRcloneMount } from "./rclone-mount.js";
import { resolveMemoryHistoryDir } from "./paths.js";

// Where one workspace's history lives: the packvcs repository kept with the workspace's files on
// storage, and this server's working copy of it, which is only a cache and is rebuilt from
// storage when missing. Device workspaces have no storage here, so theirs stays on the server
// (remoteDir and remoteUrl are null) and holds records only.
export interface MemoryHistoryTarget {
  workspaceId: string;
  workspaceRoot: string | null;
  dir: string;
  repo: HistoryRepo;
  remoteDir: string | null;
  remoteUrl: string | null;
}

export type MemoryHistoryUnavailable = "off" | "memory_off" | "outside_storage" | "not_found";

export type MemoryHistoryResolution =
  | { target: MemoryHistoryTarget; unavailable: null }
  | { target: null; unavailable: MemoryHistoryUnavailable };

export interface MemoryHistoryContext {
  db: MemoryRecordsQuery;
  storage: NormalizedStorageConfig;
  // A server-local directory shared by the API and worker.
  dataDir: string;
}

export function resolveMemoryHistoryDataDir(runtime: { tasksRoot: string }): string {
  return path.resolve(runtime.tasksRoot, "..", "memory-history");
}

const unavailable = (reason: MemoryHistoryUnavailable): MemoryHistoryResolution => ({ target: null, unavailable: reason });

export async function resolveMemoryHistoryTarget(context: MemoryHistoryContext, workspaceId: string): Promise<MemoryHistoryResolution> {
  const result = await context.db(
    `SELECT w.root_path, w.storage_backend_id, w.file_host, ws.memory_enabled,
            (SELECT memory_history_enabled FROM platform_settings WHERE id = 1) AS history_enabled
       FROM workspaces w
       LEFT JOIN workspace_settings ws ON ws.workspace_id = w.id
      WHERE w.id = $1`,
    [workspaceId]
  );
  const row = result.rows[0];
  if (!row) return unavailable("not_found");
  if (row.history_enabled !== true) return unavailable("off");
  if ((row.memory_enabled ?? DEFAULT_MEMORY_ENABLED) !== true) return unavailable("memory_off");
  const dir = path.join(context.dataDir, workspaceId);
  const target = { workspaceId, dir, repo: { gitDir: path.join(dir, "repo.git"), workTree: null } };
  const backendId = typeof row.storage_backend_id === "string" ? row.storage_backend_id : null;
  if (normalizeWorkspaceFileHost(row.file_host, backendId ?? undefined).kind === "device") {
    return { target: { ...target, workspaceRoot: null, remoteDir: null, remoteUrl: null }, unavailable: null };
  }
  const backend = findStorageBackendById(context.storage, backendId ?? context.storage.defaultWorkspaceBackendId);
  if (!backend) return unavailable("not_found");
  const rootPath = typeof row.root_path === "string" && path.isAbsolute(row.root_path) ? row.root_path : null;
  const workspaceRoot = rootPath ?? resolveWorkspaceStorageRootForBackend(backend, workspaceId);
  const remote = resolveHistoryRemote(backend, workspaceRoot, !backend.rcloneRemote && await isOnRcloneMount(workspaceRoot));
  if (typeof remote === "string") return unavailable(remote);
  return {
    target: { ...target, ...remote, workspaceRoot, repo: { ...target.repo, workTree: path.join(workspaceRoot, WORKSPACE_MEMORY_DIRNAME) } },
    unavailable: null
  };
}

// The folder a backend's rcloneRemote stands for.
export function backendRoot(backend: StorageBackendConfig): string {
  return backend.type === "local" ? backend.workspacesRoot : backend.mountPath;
}

// How packvcs reaches the history folder:
// - over rclone, when the backend names the remote behind it: uploads are confirmed and old
//   pushes are compacted;
// - through rclone's local backend, for a disk or file server;
// - by its path, for a mount with no remote named: works as is, but nothing compacts it.
export function resolveHistoryRemote(
  backend: StorageBackendConfig,
  workspaceRoot: string,
  onRcloneMount = false
): { remoteDir: string; remoteUrl: string } | "outside_storage" {
  const remoteDir = resolveMemoryHistoryDir(workspaceRoot);
  const remote = backend.rcloneRemote;
  if (!remote) {
    const throughMount = backend.type === "mounted" || onRcloneMount;
    return { remoteDir, remoteUrl: throughMount ? remoteDir : `rclone://:local:${remoteDir}` };
  }
  const relative = path.relative(backendRoot(backend), remoteDir);
  if (relative.startsWith("..") || path.isAbsolute(relative)) return "outside_storage";
  const joined = remote.endsWith(":") || remote.endsWith("/") ? `${remote}${relative}` : `${remote}/${relative}`;
  return { remoteDir, remoteUrl: `rclone://${joined.split(path.sep).join("/")}` };
}

// Whether packvcs can compact at this address. A plain path can't be.
export function historyRemoteCompacts(remoteUrl: string): boolean {
  return remoteUrl.startsWith("rclone://");
}
