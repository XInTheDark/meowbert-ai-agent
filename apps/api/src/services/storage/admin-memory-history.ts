import { getStorageBackendLabel, type StorageBackendConfig } from "@meowbert/shared/storage-backends";
import type { MemoryRecordsQuery } from "@meowbert/shared";
import { backendRoot, isOnRcloneMount, readMemoryHistoryEnabled, setMemoryHistoryEnabled } from "@meowbert/shared/memory-history";
import { query } from "../../lib/db.js";
import { storageBackendRegistry } from "./backend-registry.js";

export interface AdminMemoryHistoryBackend {
  id: string;
  label: string;
  // False where history works but nothing can compact it: a mount whose remote isn't named.
  compacts: boolean;
  mountPath: string | null;
  rcloneRemote: string | null;
}

export interface AdminMemoryHistory {
  enabled: boolean;
  backends: AdminMemoryHistoryBackend[];
}

const db: MemoryRecordsQuery = (sql, params) => query<Record<string, unknown>>(sql, params);

// History is written through a mount as is. packvcs can only compact it over rclone, so that
// needs the remote behind the mount; a local disk goes through rclone's local backend.
async function describeBackend(backend: StorageBackendConfig): Promise<AdminMemoryHistoryBackend> {
  const onMount = backend.type === "mounted" || await isOnRcloneMount(backendRoot(backend));
  return {
    id: backend.id,
    label: getStorageBackendLabel(backend),
    compacts: !onMount || Boolean(backend.rcloneRemote),
    mountPath: onMount ? backendRoot(backend) : null,
    rcloneRemote: backend.rcloneRemote ?? null
  };
}

export async function getAdminMemoryHistory(): Promise<AdminMemoryHistory> {
  return {
    enabled: await readMemoryHistoryEnabled(db),
    backends: await Promise.all(storageBackendRegistry.listBackends().map(describeBackend))
  };
}

export async function updateAdminMemoryHistory(enabled: boolean): Promise<AdminMemoryHistory> {
  await setMemoryHistoryEnabled(db, enabled);
  return getAdminMemoryHistory();
}
