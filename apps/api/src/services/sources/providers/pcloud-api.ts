import type { StoredSourceTokens } from "../source-types.js";

// The pieces of the pCloud API that browsing sources and live-syncing linked files both use.

const PCLOUD_DEFAULT_API_HOST = "api.pcloud.com";
const PCLOUD_ALLOWED_API_HOSTS = new Set(["api.pcloud.com", "eapi.pcloud.com"]);

/** Every pCloud response carries `result` (0 on success) and `error` on failure. */
export interface PCloudEnvelope {
  result?: number;
  error?: string;
}

export interface PCloudMetadata {
  id?: string;
  fileid?: number | string;
  folderid?: number | string;
  parentfolderid?: number | string;
  name?: string;
  path?: string;
  isfolder?: boolean;
  contenttype?: string;
  size?: number | string;
  modified?: string;
  hash?: number | string;
  contents?: PCloudMetadata[];
}

/** One of pCloud's API hosts: US and EU accounts are served from different ones. */
export function normalizePCloudApiHost(value: unknown): string {
  const hostname = typeof value === "string" ? value.trim().toLowerCase() : "";
  return PCLOUD_ALLOWED_API_HOSTS.has(hostname) ? hostname : PCLOUD_DEFAULT_API_HOST;
}

function resolvePCloudApiHost(tokens?: StoredSourceTokens): string {
  return normalizePCloudApiHost(tokens?.raw.hostname ?? tokens?.raw.api_hostname);
}

export function buildPCloudUrl(input: {
  accessToken: string;
  tokens?: StoredSourceTokens;
  method: string;
  params?: Record<string, string>;
}): URL {
  const url = new URL(`https://${resolvePCloudApiHost(input.tokens)}/${input.method}`);
  url.searchParams.set("access_token", input.accessToken);
  for (const [key, value] of Object.entries(input.params ?? {})) {
    url.searchParams.set(key, value);
  }
  return url;
}

/** Splits a pCloud metadata ID such as `f123` (file) or `d456` (folder). */
export function decodePCloudItemId(itemId: string): { kind: "file" | "folder"; numericId: string } {
  const match = itemId.trim().match(/^([fd])(\d+)$/i);
  if (!match) {
    throw new Error("pCloud item IDs must use pCloud metadata IDs such as f123 or d456.");
  }
  return {
    kind: match[1].toLowerCase() === "d" ? "folder" : "file",
    numericId: match[2]
  };
}

export function pcloudItemKind(item: PCloudMetadata): "file" | "folder" {
  return item.isfolder ? "folder" : "file";
}

/** The item's metadata ID, built from its numeric file or folder ID when pCloud leaves `id` out. */
export function pcloudItemId(item: PCloudMetadata): string {
  if (typeof item.id === "string" && item.id.length > 0) {
    return item.id;
  }
  const folder = pcloudItemKind(item) === "folder";
  return `${folder ? "d" : "f"}${String((folder ? item.folderid : item.fileid) ?? "")}`;
}

export function parsePCloudDate(value: unknown): string | null {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : value;
}

export function parsePCloudNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.length > 0) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}
