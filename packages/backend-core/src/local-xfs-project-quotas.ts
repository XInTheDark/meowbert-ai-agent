import path from "node:path";
import { XfsProjectQuotaManager, resolveWorkspaceStorageUnitRoot } from "@meowbert/shared";
import type { LocalStorageBackendConfig } from "@meowbert/shared/storage-backends";
import type { StorageBackendRuntimeRegistry } from "@meowbert/shared/storage-backend-runtime";
import type { Database } from "./db.js";

export interface LocalXfsProjectQuotaDeps {
  db: Pick<Database, "withTransaction">;
  storageBackendRegistry: () => StorageBackendRuntimeRegistry;
  resolveWorkspaceStorageLimitBytes: (workspaceId: string) => Promise<number | null>;
}

function assertQuotaMountContainsWorkspaceRoot(backend: LocalStorageBackendConfig): void {
  const mountPath = path.resolve(backend.xfsProjectQuota!.mountPath);
  const workspacesRoot = path.resolve(backend.workspacesRoot);
  const relative = path.relative(mountPath, workspacesRoot);

  if (relative === ".." || relative.startsWith(`..${path.sep}`)) {
    throw new Error(
      `XFS quota mount path ${mountPath} must contain the local workspaces root ${workspacesRoot}.`
    );
  }
}

async function claimWorkspaceStorageProjectId(
  db: LocalXfsProjectQuotaDeps["db"],
  workspaceId: string,
  projectIdBase: number
): Promise<number> {
  return db.withTransaction(async (client) => {
    const workspaceRes = await client.query<{ storage_project_id: number | null }>(
      `SELECT storage_project_id
         FROM workspaces
        WHERE id = $1
        FOR UPDATE`,
      [workspaceId]
    );

    if ((workspaceRes.rowCount ?? 0) === 0) {
      throw new Error("Workspace not found");
    }

    const existingProjectId = workspaceRes.rows[0]?.storage_project_id;
    if (typeof existingProjectId === "number" && Number.isFinite(existingProjectId) && existingProjectId > 0) {
      return existingProjectId;
    }

    await client.query("LOCK TABLE workspaces, storage_backend_cache_project_ids IN EXCLUSIVE MODE");
    const nextProjectIdRes = await client.query<{ next_project_id: number }>(
      `SELECT GREATEST(
          COALESCE((SELECT MAX(storage_project_id) FROM workspaces), 0) + 1,
          COALESCE((SELECT MAX(project_id) FROM storage_backend_cache_project_ids), 0) + 1,
          $1
        )::int AS next_project_id`,
      [projectIdBase]
    );
    const nextProjectId = Number(nextProjectIdRes.rows[0]?.next_project_id ?? projectIdBase);

    const updatedRes = await client.query<{ storage_project_id: number }>(
      `UPDATE workspaces
          SET storage_project_id = $2,
              updated_at = now()
        WHERE id = $1
        RETURNING storage_project_id`,
      [workspaceId, nextProjectId]
    );

    return Number(updatedRes.rows[0]?.storage_project_id ?? nextProjectId);
  });
}

/** Applies and inspects XFS project quotas on local storage backends that configure them. */
export function createLocalXfsProjectQuotas(deps: LocalXfsProjectQuotaDeps) {
  const xfsProjectQuotaManager = new XfsProjectQuotaManager();
  const appliedQuotaCache = new Map<string, Promise<void>>();

  function getLocalXfsProjectQuotaBackend(backendId: string): LocalStorageBackendConfig | null {
    const backend = deps.storageBackendRegistry().getBackend(backendId);
    if (backend.type !== "local" || !backend.xfsProjectQuota) {
      return null;
    }
    return backend;
  }

  function hasLocalXfsProjectQuota(backendId: string): boolean {
    return getLocalXfsProjectQuotaBackend(backendId) !== null;
  }

  function listConfiguredLocalXfsProjectQuotaBackends(): LocalStorageBackendConfig[] {
    return deps.storageBackendRegistry().listBackends().filter((backend): backend is LocalStorageBackendConfig =>
      backend.type === "local" && Boolean(backend.xfsProjectQuota)
    );
  }

  async function inspectConfiguredLocalXfsProjectQuotaBackend(backendId: string): Promise<{
    ready: boolean;
    message: string;
  }> {
    const backend = getLocalXfsProjectQuotaBackend(backendId);
    if (!backend?.xfsProjectQuota) {
      throw new Error(`Local backend ${backendId} does not have xfsProjectQuota configured.`);
    }
    assertQuotaMountContainsWorkspaceRoot(backend);
    const status = await xfsProjectQuotaManager.inspectMount({
      mountPath: backend.xfsProjectQuota.mountPath,
      command: backend.xfsProjectQuota.command
    });
    return { ready: status.ready, message: status.message };
  }

  async function ensureWorkspaceLocalXfsProjectQuota(input: {
    workspaceId: string;
    storageBackendId: string;
    workspaceRoot: string;
  }): Promise<void> {
    const backend = getLocalXfsProjectQuotaBackend(input.storageBackendId);
    if (!backend?.xfsProjectQuota) {
      return;
    }
    const xfsProjectQuota = backend.xfsProjectQuota;
    assertQuotaMountContainsWorkspaceRoot(backend);

    const limitBytes = await deps.resolveWorkspaceStorageLimitBytes(input.workspaceId);
    if (limitBytes === null) {
      throw new Error("A workspace storage limit must be configured on the workspace owner or as the platform default to enforce xfs workspace quotas.");
    }

    const cacheKey = [input.storageBackendId, input.workspaceId, path.resolve(input.workspaceRoot), limitBytes].join(":");
    const existing = appliedQuotaCache.get(cacheKey);
    if (existing) {
      await existing;
      return;
    }

    const pending = (async () => {
      const projectId = await claimWorkspaceStorageProjectId(deps.db, input.workspaceId, xfsProjectQuota.projectIdBase);
      await xfsProjectQuotaManager.applyProjectQuota({
        mountPath: xfsProjectQuota.mountPath,
        storageUnitRoot: resolveWorkspaceStorageUnitRoot(input.workspaceRoot),
        projectId,
        quotaBytes: limitBytes,
        command: xfsProjectQuota.command
      });
    })();
    appliedQuotaCache.set(cacheKey, pending);

    try {
      await pending;
    } catch (error) {
      appliedQuotaCache.delete(cacheKey);
      throw error;
    }
  }

  return {
    hasLocalXfsProjectQuota,
    listConfiguredLocalXfsProjectQuotaBackends,
    inspectConfiguredLocalXfsProjectQuotaBackend,
    ensureWorkspaceLocalXfsProjectQuota
  };
}
