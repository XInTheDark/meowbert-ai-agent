import { createLocalXfsProjectQuotas } from "@meowbert/backend-core/local-xfs-project-quotas";
import * as db from "../../lib/db.js";
import { resolveWorkspaceStorageLimitBytes } from "../agent-db/user-resource-limits.js";
import { storageBackendRegistry } from "./backend-registry.js";

export const {
  hasLocalXfsProjectQuota,
  listConfiguredLocalXfsProjectQuotaBackends,
  inspectConfiguredLocalXfsProjectQuotaBackend,
  ensureWorkspaceLocalXfsProjectQuota
} = createLocalXfsProjectQuotas({
  db,
  storageBackendRegistry: () => storageBackendRegistry,
  resolveWorkspaceStorageLimitBytes: (workspaceId) => resolveWorkspaceStorageLimitBytes(workspaceId)
});
