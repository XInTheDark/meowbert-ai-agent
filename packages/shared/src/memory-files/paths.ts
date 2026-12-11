import path from "node:path";
import { PROJECT_MEMORY_PARENT_DIRNAME, WORKSPACE_MEMORY_DIRNAME } from "../memory.js";

export const MEMORY_FILE_MAX_BYTES = 1024 * 1024;

// A request the Memory page made that can't be done; the message is meant for the person.
export class MemoryFileError extends Error {
  readonly exposeMessage = true;
  constructor(message: string, readonly statusCode = 400) {
    super(message);
    this.name = "MemoryFileError";
  }
}

// The folder a Memory scope shows: .memory, or a Project's folder in it.
export function memoryScopeFolder(workspaceRoot: string, projectId: string | null): string {
  const memoryDir = path.resolve(workspaceRoot, WORKSPACE_MEMORY_DIRNAME);
  return projectId ? path.resolve(memoryDir, PROJECT_MEMORY_PARENT_DIRNAME, projectId) : memoryDir;
}

// Hidden entries, the generated file index and, at workspace scope, Project folders are not shown.
export function isHiddenMemoryEntry(name: string, depth: number, projectId: string | null): boolean {
  if (name.startsWith(".")) return true;
  if (depth > 0) return false;
  return name === "index" || (projectId === null && name === PROJECT_MEMORY_PARENT_DIRNAME);
}

export function normalizeMemoryFilePath(raw: string, projectId: string | null): string {
  const segments = raw.split("/");
  const invalid = raw.length === 0 || raw.length > 500 || raw.includes("\\") || raw.includes("\0") || path.posix.isAbsolute(raw)
    || segments.some((segment, index) => segment === "" || segment === ".." || isHiddenMemoryEntry(segment, index, projectId));
  if (invalid) throw new MemoryFileError("That is not a Memory file.", 404);
  return segments.join("/");
}
