import { execFile } from "node:child_process";
import { promisify } from "node:util";

// Reads what rclone knows about the remote a storage backend names in rcloneRemote, from the
// rclone config file. This runs rclone locally and makes no call to the remote itself.
const run = promisify(execFile);
const CONFIG_DUMP_TIMEOUT_MS = 10_000;
const CONFIG_DUMP_MAX_BUFFER_BYTES = 8 * 1024 * 1024;

export interface RcloneRemoteAddress {
  // The remote's name in the rclone config, without the colon.
  name: string;
  // The folder inside the remote, "" for its root.
  path: string;
}

export type RcloneRemoteSection = Record<string, string>;

// "gdrive:meowbert-data" names the remote "gdrive" and the folder "meowbert-data". Remotes
// defined inline (":drive:..." or "name,option=value:") have no config section to read.
export function parseRcloneRemoteAddress(remote: string): RcloneRemoteAddress | null {
  const separator = remote.indexOf(":");
  const name = remote.slice(0, separator);
  if (separator <= 0 || !/^[\w][\w.+@ -]*$/.test(name)) return null;
  return { name, path: remote.slice(separator + 1).replace(/^\/+|\/+$/g, "") };
}

export async function readRcloneRemoteSection(input: {
  remoteName: string;
  rcloneConfigPath?: string;
}): Promise<RcloneRemoteSection | null> {
  const env = { ...process.env, ...(input.rcloneConfigPath ? { RCLONE_CONFIG: input.rcloneConfigPath } : {}) };
  const { stdout } = await run("rclone", ["config", "dump"], {
    env,
    timeout: CONFIG_DUMP_TIMEOUT_MS,
    maxBuffer: CONFIG_DUMP_MAX_BUFFER_BYTES
  });
  const remotes: unknown = JSON.parse(stdout);
  const section = remotes && typeof remotes === "object" ? (remotes as Record<string, unknown>)[input.remoteName] : null;
  if (!section || typeof section !== "object") return null;
  return Object.fromEntries(
    Object.entries(section).filter((entry): entry is [string, string] => typeof entry[1] === "string")
  );
}

// Whether a backend's files are kept on Google Drive, as far as its rcloneRemote says.
export async function isGoogleDriveRcloneRemote(input: { rcloneRemote?: string; rcloneConfigPath?: string }): Promise<boolean> {
  const address = input.rcloneRemote ? parseRcloneRemoteAddress(input.rcloneRemote) : null;
  if (!address) return false;
  const section = await readRcloneRemoteSection({ remoteName: address.name, rcloneConfigPath: input.rcloneConfigPath }).catch(() => null);
  return section?.type === "drive";
}
