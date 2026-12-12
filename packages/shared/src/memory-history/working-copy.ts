import fs from "node:fs/promises";
import path from "node:path";
import type { MemoryHistoryTarget } from "./location.js";

// The server's repository for a workspace is a working copy of the history on storage. It is
// dropped after this long without use and fetched again when next needed, so idle workspaces
// take no space on the server's disk.
export const MEMORY_HISTORY_WORKING_COPY_IDLE_DAYS = 7;

const LAST_USED_FILE = "last-used";

// A packvcs repository has a config.toml; an empty folder is not history.
export async function hasStorageHistory(target: MemoryHistoryTarget): Promise<boolean> {
  if (!target.remoteDir) return false;
  return fs.stat(path.join(target.remoteDir, "config.toml")).then(() => true, () => false);
}

export async function markWorkingCopyUsed(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, LAST_USED_FILE), "");
}

// Null when it was never marked, such as a copy made before this was tracked.
export async function workingCopyLastUsed(dir: string): Promise<Date | null> {
  return fs.stat(path.join(dir, LAST_USED_FILE)).then((stats) => stats.mtime, () => null);
}
