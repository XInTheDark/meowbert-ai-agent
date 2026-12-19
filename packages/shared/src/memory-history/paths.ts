import path from "node:path";
import { PROJECT_MEMORY_PARENT_DIRNAME } from "../memory.js";

// Where history is kept inside a workspace, as a packvcs repository, and where each step
// keeps its snapshot of the Memory records. Records are never written into the .memory folder.
export const MEMORY_HISTORY_DIRNAME = ".meowbert/memory-history";
export const MEMORY_HISTORY_RECORDS_DIR = ".meowbert/records";

export const MEMORY_HISTORY_MAX_FILE_BYTES = 1024 * 1024;
export const MEMORY_HISTORY_MAX_STEPS = 1_000;
export const MEMORY_HISTORY_MAX_AGE_DAYS = 90;

// Left out of history: the generated file index, checkpoint logs and the records folder.
export const MEMORY_HISTORY_EXCLUDES = ["/index/", `/${PROJECT_MEMORY_PARENT_DIRNAME}/*/index/`, ".thinking", "/.meowbert/"];

// The same rule for one path inside .memory, for code that does not go through git. Memory search
// follows it too, so history and search cover the same files.
export function isMemoryHistoryExcluded(relativePath: string): boolean {
  const parts = relativePath.split("/").filter((part) => part.length > 0);
  if (parts.includes(".thinking")) return true;
  if (parts.length < 2) return false;
  if (parts[0] === "index" || parts[0] === ".meowbert") return true;
  return parts.length > 3 && parts[0] === PROJECT_MEMORY_PARENT_DIRNAME && parts[2] === "index";
}

export function resolveMemoryHistoryDir(workspaceRoot: string): string {
  return path.resolve(workspaceRoot, MEMORY_HISTORY_DIRNAME);
}

export function workspaceRecordsPath(): string {
  return `${MEMORY_HISTORY_RECORDS_DIR}/workspace.jsonl`;
}

export function projectRecordsPath(projectId: string): string {
  return `${MEMORY_HISTORY_RECORDS_DIR}/projects/${projectId}.jsonl`;
}

export function projectFilesPath(projectId: string): string {
  return `${PROJECT_MEMORY_PARENT_DIRNAME}/${projectId}`;
}

// The paths of a step that belong to one Project, or everything for the workspace.
export function scopePathspecs(projectId: string | null): string[] {
  return projectId ? [projectFilesPath(projectId), projectRecordsPath(projectId)] : ["."];
}

export function isRecordsPath(relativePath: string): boolean {
  return relativePath.startsWith(`${MEMORY_HISTORY_RECORDS_DIR}/`);
}

// The records file a path is, or null for a Memory file.
export function recordsScopeOfPath(relativePath: string): { scope: "workspace" | "project"; projectId: string | null } | null {
  if (relativePath === workspaceRecordsPath()) return { scope: "workspace", projectId: null };
  const match = relativePath.match(/^\.meowbert\/records\/projects\/([^/]+)\.jsonl$/);
  return match ? { scope: "project", projectId: match[1]! } : null;
}

export function projectIdOfMemoryPath(relativePath: string): string | null {
  const [parent, projectId] = relativePath.split("/");
  return parent === PROJECT_MEMORY_PARENT_DIRNAME && projectId ? projectId : null;
}
