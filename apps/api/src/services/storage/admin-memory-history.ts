import { getStorageBackendLabel, type StorageBackendConfig } from "@meowbert/shared/storage-backends";
import type { MemoryRecordsQuery } from "@meowbert/shared";
import { backendRoot, isOnRcloneMount, readMemoryHistoryEnabled, setMemoryHistoryEnabled } from "@meowbert/shared/memory-history";
import { query } from "../../lib/db.js";
import { storageBackendRegistry } from "./backend-registry.js";

export interface AdminMemoryHistoryBackend {
  id: string;
  label: string;
  ready: boolean;
  mountPath: string | null;
  rcloneRemote: string | null;
}

export interface AdminMemoryHistory {
  enabled: boolean;
  backends: AdminMemoryHistoryBackend[];
}

const db: MemoryRecordsQuery = (sql, params) => query<Record<string, unknown>>(sql, params);

// Local disks are reached through rclone's local backend; mounted storage, including a local
// backend on an rclone mount, needs the remote behind it.
async function describeBackend(backend: StorageBackendConfig): Promise<AdminMemoryHistoryBackend> {
  const needsRemote = backend.type === "mounted" || await isOnRcloneMount(backendRoot(backend));
  return {
    id: backend.id,
    label: getStorageBackendLabel(backend),
    ready: !needsRemote || Boolean(backend.rcloneRemote),
    mountPath: needsRemote ? backendRoot(backend) : null,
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
