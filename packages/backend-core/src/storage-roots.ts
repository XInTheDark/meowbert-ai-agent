import { assertServerWorkspaceFiles, normalizeWorkspaceFileHost, resolveCanonicalStorageRoot } from "@meowbert/shared";
import type { StorageBackendRuntimeRegistry } from "@meowbert/shared/storage-backend-runtime";
import type { QueryFn } from "./db.js";

export interface StorageRootDeps {
  db: { query: QueryFn };
  storageBackendRegistry: () => StorageBackendRuntimeRegistry;
  ensureWorkspaceQuota: (input: { workspaceId: string; storageBackendId: string; workspaceRoot: string }) => Promise<void>;
}

export interface StorageRootInput {
  workspaceId: string;
  configuredRoot: string;
  storageBackendId?: string | null;
}

/** Resolves the canonical on-disk roots of workspaces and projects, persisting a root that moved. */
export function createStorageRoots(deps: StorageRootDeps) {
  async function persistRoot(table: "workspaces" | "environments", id: string, rootPath: string): Promise<void> {
    await deps.db.query(
      `UPDATE ${table}
          SET root_path = $2,
              updated_at = now()
        WHERE id = $1`,
      [id, rootPath]
    );
  }

  async function resolveWorkspaceBackendId(workspaceId: string, providedBackendId?: string | null): Promise<string> {
    const workspaceRes = await deps.db.query<{ storage_backend_id: string; file_host?: unknown }>(
      `SELECT storage_backend_id, file_host
         FROM workspaces
        WHERE id = $1`,
      [workspaceId]
    );
    if ((workspaceRes.rowCount ?? 0) === 0) {
      throw new Error("Workspace not found");
    }
    const row = workspaceRes.rows[0];
    assertServerWorkspaceFiles(workspaceId, normalizeWorkspaceFileHost(row.file_host, row.storage_backend_id));
    return providedBackendId?.trim() || row.storage_backend_id?.trim() || deps.storageBackendRegistry().getConfiguredDefaultBackendId();
  }

  async function resolveManagedWorkspaceRoot(input: { workspaceId: string; storageBackendId: string }): Promise<string> {
    const registry = deps.storageBackendRegistry();
    await registry.ensureBackendReady(input.storageBackendId);
    return registry.resolveManagedWorkspaceRoot(input.storageBackendId, input.workspaceId);
  }

  async function resolveManagedEnvironmentRoot(input: {
    workspaceId: string;
    environmentId: string;
    storageBackendId: string;
  }): Promise<string> {
    const registry = deps.storageBackendRegistry();
    await registry.ensureBackendReady(input.storageBackendId);
    return registry.resolveManagedEnvironmentRoot(input.storageBackendId, input.workspaceId, input.environmentId);
  }

  async function resolveWorkspaceRoot(input: StorageRootInput): Promise<string> {
    const storageBackendId = await resolveWorkspaceBackendId(input.workspaceId, input.storageBackendId);
    const workspaceRoot = await resolveCanonicalStorageRoot({
      configuredRoot: input.configuredRoot,
      managedRoot: await resolveManagedWorkspaceRoot({ workspaceId: input.workspaceId, storageBackendId }),
      persistRoot: async (rootPath) => persistRoot("workspaces", input.workspaceId, rootPath)
    });
    await deps.ensureWorkspaceQuota({ workspaceId: input.workspaceId, storageBackendId, workspaceRoot });
    return workspaceRoot;
  }

  async function resolveEnvironmentRoot(input: StorageRootInput & { environmentId: string }): Promise<string> {
    const storageBackendId = await resolveWorkspaceBackendId(input.workspaceId, input.storageBackendId);
    return resolveCanonicalStorageRoot({
      configuredRoot: input.configuredRoot,
      managedRoot: await resolveManagedEnvironmentRoot({
        workspaceId: input.workspaceId,
        environmentId: input.environmentId,
        storageBackendId
      }),
      persistRoot: async (rootPath) => persistRoot("environments", input.environmentId, rootPath)
    });
  }

  return {
    resolveWorkspaceBackendId,
    resolveManagedWorkspaceRoot,
    resolveManagedEnvironmentRoot,
    resolveWorkspaceRoot,
    resolveEnvironmentRoot
  };
}
