import { MEMORY_RECORD_TYPE_LABELS, type MemoryRecord, type MemoryRecordType } from "@meowbert/shared";
import type { RunMemoryRecords } from "./ports/run-bootstrap.js";

// The pinned Memory records every run sees, grouped by type. When they outgrow the budget the
// types at the end of TYPE_ORDER give way first, and the prompt says how many were left out.
export const PINNED_RECORDS_PROMPT_MAX_CHARS = 20_000;

const TYPE_ORDER: MemoryRecordType[] = [
  "instruction",
  "constraint",
  "decision",
  "resource",
  "ruled_out",
  "procedure",
  "fact",
  "open_question"
];
const SCOPE_ORDER = { task: 0, project: 1, workspace: 2 } as const;

function recordLine(record: MemoryRecord): string {
  const origin = [record.source, record.updatedAt.slice(0, 10), ...(record.link ? [`see ${record.link}`] : [])].join(", ");
  return `- \`${record.scope}/${record.key}\`: ${record.value.replace(/\s*\n\s*/g, " ")} (${origin})`;
}

function orderRecords(records: MemoryRecord[]): MemoryRecord[] {
  return [...records].sort((left, right) =>
    TYPE_ORDER.indexOf(left.type) - TYPE_ORDER.indexOf(right.type)
    || SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope]
    || left.key.localeCompare(right.key));
}

// Renders records until the budget runs out; returns the lines and how many records did not fit.
export function renderPinnedRecords(records: MemoryRecord[], maxChars = PINNED_RECORDS_PROMPT_MAX_CHARS): { lines: string[]; omitted: number } {
  const lines: string[] = [];
  let used = 0;
  let shown = 0;
  let currentType: MemoryRecordType | null = null;
  for (const record of orderRecords(records)) {
    const heading = record.type === currentType ? [] : [`**${MEMORY_RECORD_TYPE_LABELS[record.type]}**`];
    const entry = [...heading, recordLine(record)];
    const size = entry.reduce((sum, line) => sum + line.length + 1, 0);
    if (used + size > maxChars) break;
    lines.push(...entry);
    used += size;
    shown += 1;
    currentType = record.type;
  }
  return { lines, omitted: records.length - shown };
}

export function buildPinnedRecordsSection(records: RunMemoryRecords | null): string[] {
  const pinned = records?.pinned ?? [];
  const unpinned = records?.unpinnedCount ?? 0;
  if (pinned.length === 0) {
    return [
      "### Pinned Memory Records",
      unpinned > 0
        ? `No records are pinned. ${unpinned.toLocaleString("en-US")} unpinned ${unpinned === 1 ? "record is" : "records are"} available through \`memory_query\`.`
        : "There are no Memory records yet.",
      ""
    ];
  }
  const { lines, omitted } = renderPinnedRecords(pinned);
  const notes = [
    ...(omitted > 0 ? [`${omitted.toLocaleString("en-US")} more pinned ${omitted === 1 ? "record" : "records"} did not fit here; consider unpinning or retiring some.`] : []),
    ...(unpinned > 0 ? [`${unpinned.toLocaleString("en-US")} unpinned ${unpinned === 1 ? "record" : "records"} are not shown.`] : [])
  ];
  return [
    "### Pinned Memory Records",
    "These hold for this run unless the user says otherwise. Each line is `scope/key`, the value, then its source and date.",
    "",
    ...lines,
    ...(notes.length > 0 ? ["", `${notes.join(" ")} Find them with \`memory_query\`.`] : []),
    ""
  ];
}
