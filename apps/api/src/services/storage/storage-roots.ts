import { createStorageRoots } from "@meowbert/backend-core/storage-roots";
import * as db from "../../lib/db.js";
import { storageBackendRegistry } from "./backend-registry.js";
import { ensureWorkspaceLocalXfsProjectQuota } from "./local-xfs-project-quotas.js";

export const storageRoots = createStorageRoots({
  db,
  storageBackendRegistry: () => storageBackendRegistry,
  ensureWorkspaceQuota: (input) => ensureWorkspaceLocalXfsProjectQuota(input)
});
