import { createUserResourceLimits } from "@meowbert/backend-core/user-resource-limits";
import { config } from "../../lib/config.js";
import * as db from "../../lib/db.js";

export const { resolveUserSandboxContainerResources, resolveWorkspaceStorageLimitBytes } = createUserResourceLimits({
  db,
  sandboxResourceDefaults: () => config.runtime.sandbox.resources
});
