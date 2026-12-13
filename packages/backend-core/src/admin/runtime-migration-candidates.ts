import path from "node:path";
import type { StorageBackendRuntimeRegistry } from "@meowbert/shared/storage-backend-runtime";
import type { QueryFn } from "../db.js";

export type AdminRuntimeMigrationKey = "nest_environment_roots" | "provision_local_xfs_project_quotas";

export interface PendingEnvironmentRootMove {
  id: string;
  workspace_id: string;
  root_path: string;
  storage_backend_id: string;
  target_root: string;
}

export interface XfsQuotaWorkspace {
  id: string;
  root_path: string;
  storage_backend_id: string;
  storage_project_id: number | null;
}

function needsMove(currentRoot: string, targetRoot: string): boolean {
  const trimmed = currentRoot.trim();
  return !trimmed || path.resolve(trimmed) !== targetRoot;
}

/** Server-hosted projects whose root is not yet the managed root inside their workspace storage unit. */
export async function listPendingEnvironmentRootMoves(
  db: { query: QueryFn },
  registry: StorageBackendRuntimeRegistry
): Promise<PendingEnvironmentRootMove[]> {
  const environmentsRes = await db.query<Omit<PendingEnvironmentRootMove, "target_root">>(
    `SELECT e.id,
            e.workspace_id,
            e.root_path,
            w.storage_backend_id
       FROM environments e
       JOIN workspaces w ON w.id = e.workspace_id
      WHERE w.file_host->>'kind' IS DISTINCT FROM 'device'
      ORDER BY e.created_at ASC, e.id ASC`
  );
  return environmentsRes.rows.flatMap((environment) => {
    const targetRoot = registry.resolveManagedEnvironmentRoot(environment.storage_backend_id, environment.workspace_id, environment.id);
    return needsMove(environment.root_path, targetRoot) ? [{ ...environment, target_root: targetRoot }] : [];
  });
}

/** Server-hosted workspaces on the given XFS-quota backends, oldest first. */
export async function listXfsQuotaWorkspaces(db: { query: QueryFn }, backendIds: string[]): Promise<XfsQuotaWorkspace[]> {
  if (backendIds.length === 0) {
    return [];
  }
  const workspacesRes = await db.query<XfsQuotaWorkspace>(
    `SELECT id, root_path, storage_backend_id, storage_project_id
       FROM workspaces
      WHERE storage_backend_id = ANY($1::text[])
        AND file_host->>'kind' IS DISTINCT FROM 'device'
      ORDER BY created_at ASC, id ASC`,
    [backendIds]
  );
  return workspacesRes.rows;
}

/** Whether a workspace still has to move onto its managed XFS root or get a project quota id. */
export function xfsWorkspaceNeedsMigration(workspace: XfsQuotaWorkspace, registry: StorageBackendRuntimeRegistry): boolean {
  const targetRoot = registry.resolveManagedWorkspaceRoot(workspace.storage_backend_id, workspace.id);
  return needsMove(workspace.root_path, targetRoot) || workspace.storage_project_id === null;
}
