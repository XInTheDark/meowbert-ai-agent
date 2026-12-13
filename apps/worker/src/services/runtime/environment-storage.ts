import { storageRoots } from "../storage/storage-roots.js";

export function resolveManagedTaskEnvironmentRoot(input: {
  workspaceId: string;
  environmentId: string;
  storageBackendId: string;
}): Promise<string> {
  return storageRoots.resolveManagedEnvironmentRoot(input);
}

export function resolveTaskEnvironmentRoot(input: {
  workspaceId: string;
  environmentId: string;
  rootPath: string;
  storageBackendId?: string | null;
}): Promise<string> {
  return storageRoots.resolveEnvironmentRoot({
    workspaceId: input.workspaceId,
    environmentId: input.environmentId,
    configuredRoot: input.rootPath,
    storageBackendId: input.storageBackendId
  });
}
