import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { MemoryFileContent } from "../memory-history/types.js";
import { withMemoryWriteLock } from "../memory-write-lock.js";
import { ensureSandboxWritablePath } from "../sandbox-permissions.js";
import { resolveRealPathWithinRoot } from "../server-security.js";
import { MEMORY_FILE_MAX_BYTES, MemoryFileError, memoryScopeFolder, normalizeMemoryFilePath } from "./paths.js";

export interface MemoryFileLocation {
  workspaceRoot: string;
  projectId: string | null;
  path: string;
}

const hashOf = (content: Buffer | string) => createHash("sha256").update(content).digest("hex");

async function resolveMemoryFile(location: MemoryFileLocation): Promise<{ relative: string; absolute: string }> {
  const relative = normalizeMemoryFilePath(location.path, location.projectId);
  const root = memoryScopeFolder(location.workspaceRoot, location.projectId);
  const resolved = await resolveRealPathWithinRoot(root, relative).catch(() => {
    throw new MemoryFileError("This Memory file no longer exists.", 404);
  });
  return { relative, absolute: resolved.absolutePath };
}

export async function readMemoryFile(location: MemoryFileLocation): Promise<MemoryFileContent> {
  const file = await resolveMemoryFile(location);
  const stats = await fs.stat(file.absolute);
  if (!stats.isFile()) throw new MemoryFileError("That is not a Memory file.", 404);
  if (stats.size > MEMORY_FILE_MAX_BYTES) throw new MemoryFileError("This file is too large to show here. Open it in Files.", 413);
  const buffer = await fs.readFile(file.absolute);
  if (buffer.includes(0)) throw new MemoryFileError("This is not a text file. Open it in Files.", 415);
  return { path: file.relative, content: buffer.toString("utf8"), hash: hashOf(buffer), modifiedAt: stats.mtime.toISOString() };
}

// Saves an edit only if the file is still the one that was read, so a task's change is never lost.
export async function writeMemoryFile(location: MemoryFileLocation, content: string, baseHash: string): Promise<MemoryFileContent> {
  if (Buffer.byteLength(content) > MEMORY_FILE_MAX_BYTES) throw new MemoryFileError("Memory files can be at most 1 MB.", 413);
  return withMemoryWriteLock(location.workspaceRoot, async () => {
    const current = await readMemoryFile(location);
    if (current.hash !== baseHash) {
      throw new MemoryFileError("This file changed since you opened it. Reload it and make your edit again.", 409);
    }
    const file = await resolveMemoryFile(location);
    const temporary = path.join(location.workspaceRoot, `.memory-write-${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temporary, content, { encoding: "utf8", flag: "wx" });
      await fs.rename(temporary, file.absolute);
      // file.absolute is resolved through symlinks, so the root has to be too.
      await ensureSandboxWritablePath({ rootPath: await fs.realpath(memoryScopeFolder(location.workspaceRoot, null)), targetPath: file.absolute });
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return readMemoryFile(location);
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ELOCKED") throw new MemoryFileError("A task is editing Memory right now. Try again in a moment.", 409);
    throw error;
  });
}
