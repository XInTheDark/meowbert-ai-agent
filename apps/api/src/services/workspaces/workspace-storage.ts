import { storageRoots } from "../storage/storage-roots.js";

export function resolveWorkspaceBackendId(workspaceId: string, providedBackendId?: string | null): Promise<string> {
  return storageRoots.resolveWorkspaceBackendId(workspaceId, providedBackendId);
}

export function resolveManagedWorkspaceStorageRoot(input: { workspaceId: string; storageBackendId: string }): Promise<string> {
  return storageRoots.resolveManagedWorkspaceRoot(input);
}

export function ensureWorkspaceStorageRoot(input: {
  id: string;
  root_path: string;
  storage_backend_id?: string | null;
}): Promise<string> {
  return storageRoots.resolveWorkspaceRoot({
    workspaceId: input.id,
    configuredRoot: input.root_path,
    storageBackendId: input.storage_backend_id
  });
}
