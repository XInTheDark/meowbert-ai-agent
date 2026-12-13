import { storageRoots } from "../storage/storage-roots.js";

export function resolveManagedEnvironmentStorageRoot(input: {
  workspaceId: string;
  environmentId: string;
  storageBackendId: string;
}): Promise<string> {
  return storageRoots.resolveManagedEnvironmentRoot(input);
}

export function ensureEnvironmentStorageRoot(input: {
  id: string;
  workspace_id: string;
  root_path: string;
  workspace_storage_backend_id?: string | null;
}): Promise<string> {
  return storageRoots.resolveEnvironmentRoot({
    workspaceId: input.workspace_id,
    environmentId: input.id,
    configuredRoot: input.root_path,
    storageBackendId: input.workspace_storage_backend_id
  });
}
