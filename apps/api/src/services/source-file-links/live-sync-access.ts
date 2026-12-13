import type { SourceProvider } from "../sources/source-types.js";
import { resolveWorkspaceSourceAccess } from "../sources/source-access.js";
import { getSourceCatalogEntry } from "../sources/source-catalog.js";
import { sourceConnectionCanWrite } from "../sources/workspace-source-connections.js";
import { SourceFileLinkProviderError } from "./provider-errors.js";

/**
 * The workspace's connection to a cloud drive, for live sync of a file from one of its sources.
 * Refuses sources of another provider, and connections without write access when writing.
 */
export async function resolveLiveSyncSourceAccess(input: {
  workspaceId: string;
  sourceId: string;
  provider: SourceProvider;
  providerLabel: string;
  requireWriteAccess?: boolean;
  requiresAdminCredentials?: boolean;
}) {
  const source = getSourceCatalogEntry(input.sourceId);
  if (!source || source.provider !== input.provider) {
    throw new Error(`${input.providerLabel} live sync is only supported for ${input.providerLabel} file sources.`);
  }
  const access = await resolveWorkspaceSourceAccess({
    workspaceId: input.workspaceId,
    provider: input.provider,
    ...(input.requiresAdminCredentials === undefined ? {} : { requiresAdminCredentials: input.requiresAdminCredentials })
  });
  if (input.requireWriteAccess === true && !sourceConnectionCanWrite(access.connection)) {
    throw new SourceFileLinkProviderError(
      `Reconnect the workspace ${input.providerLabel} source to grant write access before using live sync.`,
      { statusCode: 409 }
    );
  }
  return access;
}
