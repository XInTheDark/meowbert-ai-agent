import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { projectRecordsPath, workspaceRecordsPath } from "./paths.js";
import type { MemoryRecordSnapshot } from "./types.js";

// Workspace and Project records as history files, one record per line and sorted by key, so an
// unchanged record leaves its line unchanged. Task and swarm records are working notes and stay out.
export async function loadRecordsSnapshot(db: MemoryRecordsQuery, workspaceId: string): Promise<Map<string, string>> {
  const result = await db(
    `SELECT scope, project_id, key, value, pinned, source, link
       FROM memory_records
      WHERE workspace_id = $1 AND status = 'active' AND scope IN ('workspace', 'project')
      ORDER BY scope, project_id, key`,
    [workspaceId]
  );
  const files = new Map<string, string>();
  for (const row of result.rows) {
    const file = row.scope === "project" ? projectRecordsPath(String(row.project_id)) : workspaceRecordsPath();
    const line = serializeRecord(String(row.key), {
      value: String(row.value),
      pinned: row.pinned === true,
      source: String(row.source),
      link: typeof row.link === "string" ? row.link : null
    });
    files.set(file, (files.get(file) ?? "") + line);
  }
  return files;
}

function serializeRecord(key: string, record: MemoryRecordSnapshot): string {
  return `${JSON.stringify({ key, value: record.value, pinned: record.pinned, source: record.source, link: record.link })}\n`;
}

export function parseRecordsFile(content: string | null): Map<string, MemoryRecordSnapshot> {
  const records = new Map<string, MemoryRecordSnapshot>();
  for (const line of (content ?? "").split("\n")) {
    const record = parseRecordLine(line);
    if (record) records.set(record.key, record.snapshot);
  }
  return records;
}

export function parseRecordLine(line: string): { key: string; snapshot: MemoryRecordSnapshot } | null {
  if (!line.startsWith("{")) return null;
  try {
    const value = JSON.parse(line) as Partial<MemoryRecordSnapshot> & { key?: unknown };
    if (typeof value.key !== "string" || typeof value.value !== "string") return null;
    return {
      key: value.key,
      snapshot: {
        value: value.value,
        pinned: value.pinned === true,
        source: typeof value.source === "string" ? value.source : "",
        link: typeof value.link === "string" ? value.link : null
      }
    };
  } catch {
    return null;
  }
}

export function sameRecord(left: MemoryRecordSnapshot, right: MemoryRecordSnapshot): boolean {
  return left.value === right.value && left.pinned === right.pinned && left.link === right.link;
}
