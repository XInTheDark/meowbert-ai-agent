import type { MemoryFileEntry } from "@meowbert/shared/memory-history-types";
import type { MemoryRecord } from "@meowbert/shared/memory-records";

export const MEMORY_MAIN_FILE = "MEMORY.md";
// The composer's suggested actions; tasks don't read it.
const SUGGESTED_ACTIONS_FILE = "actions.json";

export type MemoryNavFileRow = { type: "folder" | "file"; path: string; name: string; depth: number };

export interface MemoryScopeRecords {
  pinned: MemoryRecord[];
  other: MemoryRecord[];
  // Working notes that tasks and Agent Swarms keep for themselves.
  notes: MemoryRecord[];
}

// The records of one scope: a Project's (with its tasks' notes), or the workspace's own.
export function scopeRecords(records: MemoryRecord[], projectId: string | null): MemoryScopeRecords {
  const inScope = records.filter((record) => (projectId ? record.projectId === projectId : record.scope === "workspace"));
  const lasting = inScope.filter((record) => record.scope === "workspace" || record.scope === "project");
  return {
    pinned: lasting.filter((record) => record.pinned),
    other: lasting.filter((record) => !record.pinned),
    notes: inScope.filter((record) => record.scope === "task" || record.scope === "swarm")
  };
}

// Files other than MEMORY.md, as an indented tree: each folder once, before its files.
export function lookupFileRows(files: MemoryFileEntry[], filter: string): MemoryNavFileRow[] {
  const needle = filter.trim().toLowerCase();
  const rows: MemoryNavFileRow[] = [];
  const seen = new Set<string>();
  const paths = files.map((file) => file.path)
    .filter((path) => path !== MEMORY_MAIN_FILE && path !== SUGGESTED_ACTIONS_FILE && (!needle || path.toLowerCase().includes(needle)))
    .sort((left, right) => left.localeCompare(right));
  for (const path of paths) {
    const segments = path.split("/");
    segments.slice(0, -1).forEach((name, index) => {
      const folder = segments.slice(0, index + 1).join("/");
      if (!seen.has(folder)) rows.push({ type: "folder", path: folder, name, depth: index });
      seen.add(folder);
    });
    rows.push({ type: "file", path, name: segments[segments.length - 1]!, depth: segments.length - 1 });
  }
  return rows;
}

export function matchesRecord(record: MemoryRecord, filter: string): boolean {
  const needle = filter.trim().toLowerCase();
  return !needle || `${record.key} ${record.value}`.toLowerCase().includes(needle);
}
