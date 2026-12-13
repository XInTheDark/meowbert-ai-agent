import { storageRoots } from "../storage/storage-roots.js";

export function resolveManagedTaskWorkspaceRoot(input: { workspaceId: string; storageBackendId: string }): Promise<string> {
  return storageRoots.resolveManagedWorkspaceRoot(input);
}

export function resolveTaskWorkspaceRoot(input: {
  workspaceId: string;
  rootPath: string;
  storageBackendId?: string | null;
}): Promise<string> {
  return storageRoots.resolveWorkspaceRoot({
    workspaceId: input.workspaceId,
    configuredRoot: input.rootPath,
    storageBackendId: input.storageBackendId
  });
}
