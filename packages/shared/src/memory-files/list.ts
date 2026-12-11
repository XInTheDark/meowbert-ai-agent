import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { WORKSPACE_MEMORY_MAIN_FILENAME } from "../memory.js";
import type { MemoryFileEntry } from "../memory-history/types.js";
import { isHiddenMemoryEntry, memoryScopeFolder } from "./paths.js";

const MAX_FILES = 1_000;
const MAX_DEPTH = 6;

// The Memory folder is small and Meowbert's own, so listing it is a bounded walk.
export async function listMemoryFiles(workspaceRoot: string, projectId: string | null): Promise<MemoryFileEntry[]> {
  const root = memoryScopeFolder(workspaceRoot, projectId);
  const files: MemoryFileEntry[] = [];
  const pending = [{ dir: root, prefix: "", depth: 0 }];
  while (pending.length > 0 && files.length < MAX_FILES) {
    const { dir, prefix, depth } = pending.shift()!;
    for (const entry of await readEntries(dir)) {
      if (isHiddenMemoryEntry(entry.name, depth, projectId)) continue;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory() && depth < MAX_DEPTH) pending.push({ dir: path.join(dir, entry.name), prefix: relative, depth: depth + 1 });
      if (!entry.isFile()) continue;
      const stats = await fs.stat(path.join(dir, entry.name));
      files.push({ path: relative, size: stats.size, modifiedAt: stats.mtime.toISOString() });
    }
  }
  // MEMORY.md first: every task loads it.
  return files.sort((left, right) =>
    Number(right.path === WORKSPACE_MEMORY_MAIN_FILENAME) - Number(left.path === WORKSPACE_MEMORY_MAIN_FILENAME)
    || left.path.localeCompare(right.path));
}

async function readEntries(dir: string): Promise<Dirent[]> {
  return fs.readdir(dir, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
}
