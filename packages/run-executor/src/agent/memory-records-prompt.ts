import type { MemoryRecord } from "@meowbert/shared";
import type { RunMemoryRecords } from "./ports/run-bootstrap.js";

// The pinned Memory records every run sees, in one list. When they outgrow the budget the broadest
// scopes give way first, and the prompt says how many were left out. Swarm records are not here:
// they change as the work goes, so the leader sees them in its turn notes instead.
export const PINNED_RECORDS_PROMPT_MAX_CHARS = 20_000;

const SCOPE_ORDER = { task: 0, swarm: 1, project: 2, workspace: 3 } as const;

export function formatRecordLine(record: MemoryRecord): string {
  const origin = [record.source, record.updatedAt.slice(0, 10), ...(record.link ? [`see ${record.link}`] : [])].join(", ");
  return `- \`${record.scope}/${record.key}\`: ${record.value.replace(/\s*\n\s*/g, " ")} (${origin})`;
}

// Renders records until the budget runs out; returns the lines and how many records did not fit.
export function renderPinnedRecords(records: MemoryRecord[], maxChars = PINNED_RECORDS_PROMPT_MAX_CHARS): { lines: string[]; omitted: number } {
  const ordered = [...records].sort((left, right) => SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope] || left.key.localeCompare(right.key));
  const lines: string[] = [];
  let used = 0;
  for (const record of ordered) {
    const line = formatRecordLine(record);
    if (used + line.length + 1 > maxChars) break;
    lines.push(line);
    used += line.length + 1;
  }
  return { lines, omitted: records.length - lines.length };
}

// Stays the same while the pinned records do: other tasks adding unpinned records must not change
// every run's prompt.
export function buildPinnedRecordsSection(records: RunMemoryRecords | null): string[] {
  const pinned = records?.pinned ?? [];
  if (pinned.length === 0) {
    return ["### Pinned Memory Records", "No records are pinned. Use `memory_query` to find any others.", ""];
  }
  const { lines, omitted } = renderPinnedRecords(pinned);
  return [
    "### Pinned Memory Records",
    "These hold for this run unless the user says otherwise. Each line is `scope/key`, the value, then its source and date.",
    "",
    ...lines,
    "",
    omitted > 0
      ? `${omitted.toLocaleString("en-US")} more pinned ${omitted === 1 ? "record" : "records"} did not fit here; consider unpinning or retiring some. Unpinned records are not listed. Find either with \`memory_query\`.`
      : "Unpinned records are not listed; find them with `memory_query`.",
    ""
  ];
}
