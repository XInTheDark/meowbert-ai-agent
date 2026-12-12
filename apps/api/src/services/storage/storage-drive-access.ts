import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parseRcloneRemoteAddress, readRcloneRemoteSection, type RcloneRemoteSection } from "@meowbert/shared/storage-rclone-remote";
import type { StorageBackendConfig } from "@meowbert/shared/storage-backends";
import { config } from "../../lib/config.js";
import { SourceFileLinkActionError } from "../source-file-links/provider-errors.js";

// Google Drive access for a storage backend whose rcloneRemote is a Drive remote, taken from
// the rclone config that defines it. The token is only read and refreshed in memory; the
// rclone config file is never written here.
const run = promisify(execFile);
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const TOKEN_EXPIRY_MARGIN_MS = 60_000;
const RCLONE_REFRESH_TIMEOUT_MS = 30_000;

export interface StorageDriveAccess {
  accessToken: string;
  // The Drive folder the remote's root stands for.
  rootFolderId: string;
  // The folder inside the remote that the backend's root is mounted from, "" for the remote's root.
  remotePath: string;
}

interface DriveToken {
  accessToken: string;
  // Wall-clock time, as Google reports token expiry.
  expiresAt: number;
}

const tokens = new Map<string, DriveToken>();

function isFresh(token: DriveToken | null | undefined): token is DriveToken {
  return Boolean(token && token.expiresAt - Date.now() > TOKEN_EXPIRY_MARGIN_MS);
}

function readStoredToken(section: RcloneRemoteSection): { token: DriveToken | null; refreshToken: string | null } {
  try {
    const stored = JSON.parse(section.token ?? "") as { access_token?: unknown; refresh_token?: unknown; expiry?: unknown };
    const expiresAt = typeof stored.expiry === "string" ? Date.parse(stored.expiry) : Number.NaN;
    return {
      token: typeof stored.access_token === "string" && Number.isFinite(expiresAt)
        ? { accessToken: stored.access_token, expiresAt }
        : null,
      refreshToken: typeof stored.refresh_token === "string" && stored.refresh_token ? stored.refresh_token : null
    };
  } catch {
    return { token: null, refreshToken: null };
  }
}

async function refreshWithClientCredentials(section: RcloneRemoteSection, refreshToken: string): Promise<DriveToken | null> {
  const response = await fetch(section.token_url || GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: section.client_id ?? "",
      client_secret: section.client_secret ?? ""
    })
  });
  const payload = await response.json().catch(() => null) as { access_token?: unknown; expires_in?: unknown } | null;
  if (!response.ok || typeof payload?.access_token !== "string") return null;
  const lifetimeSeconds = typeof payload.expires_in === "number" ? payload.expires_in : 0;
  return { accessToken: payload.access_token, expiresAt: Date.now() + lifetimeSeconds * 1000 };
}

// A remote without its own client ID uses rclone's built-in one, so only rclone can refresh
// its token. One cheap call makes it do that and save the result to its config.
async function refreshThroughRclone(remoteName: string): Promise<DriveToken | null> {
  const rcloneConfigPath = config.storage.rcloneConfigPath;
  const env = { ...process.env, ...(rcloneConfigPath ? { RCLONE_CONFIG: rcloneConfigPath } : {}) };
  await run("rclone", ["about", `${remoteName}:`, "--json"], { env, timeout: RCLONE_REFRESH_TIMEOUT_MS }).catch(() => null);
  const section = await readRcloneRemoteSection({ remoteName, rcloneConfigPath }).catch(() => null);
  return section ? readStoredToken(section).token : null;
}

async function resolveAccessToken(remoteName: string, section: RcloneRemoteSection): Promise<string> {
  const cacheKey = `${config.storage.rcloneConfigPath ?? ""}\n${remoteName}`;
  const cached = tokens.get(cacheKey);
  if (isFresh(cached)) return cached.accessToken;

  const stored = readStoredToken(section);
  let token = isFresh(stored.token) ? stored.token : null;
  if (!token && stored.refreshToken && section.client_id && section.client_secret) {
    token = await refreshWithClientCredentials(section, stored.refreshToken);
  }
  if (!isFresh(token)) {
    token = await refreshThroughRclone(remoteName);
  }
  if (!isFresh(token)) {
    throw new SourceFileLinkActionError(
      `Could not get Google Drive access for the rclone remote "${remoteName}". Search needs a remote that signs in with OAuth and an rclone config the server can update, or a remote with its own client ID and secret.`
    );
  }
  tokens.set(cacheKey, token);
  return token.accessToken;
}

export async function resolveStorageDriveAccess(backend: StorageBackendConfig): Promise<StorageDriveAccess> {
  const address = backend.rcloneRemote ? parseRcloneRemoteAddress(backend.rcloneRemote) : null;
  const section = address
    ? await readRcloneRemoteSection({ remoteName: address.name, rcloneConfigPath: config.storage.rcloneConfigPath }).catch(() => null)
    : null;
  if (!address || section?.type !== "drive") {
    throw new SourceFileLinkActionError("Folder search is only available for linked Google Drive folders, or when this workspace's files are stored on Google Drive.");
  }
  return {
    accessToken: await resolveAccessToken(address.name, section),
    rootFolderId: section.root_folder_id || section.team_drive || "root",
    remotePath: address.path
  };
}

export function clearStorageDriveTokenCache(): void {
  tokens.clear();
}
