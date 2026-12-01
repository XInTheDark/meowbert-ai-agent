// Memory records: settled points kept as rows, one current version per key and scope. Pinned
// records are loaded into every run; the rest are found with memory_query. Documents (overviews,
// how things work, specs) stay as Markdown files in .memory.

export const MEMORY_RECORD_TYPES = [
  "decision",
  "instruction",
  "constraint",
  "resource",
  "fact",
  "procedure",
  "ruled_out",
  "open_question"
] as const;
export type MemoryRecordType = (typeof MEMORY_RECORD_TYPES)[number];

export const MEMORY_RECORD_SCOPES = ["workspace", "project", "task"] as const;
export type MemoryRecordScope = (typeof MEMORY_RECORD_SCOPES)[number];

export const MEMORY_RECORD_SOURCES = ["user", "task", "check"] as const;
export type MemoryRecordSource = (typeof MEMORY_RECORD_SOURCES)[number];

export const MEMORY_RECORD_STATUSES = ["active", "superseded", "retired"] as const;
export type MemoryRecordStatus = (typeof MEMORY_RECORD_STATUSES)[number];

export const MEMORY_RECORD_KEY_MAX_CHARS = 80;
export const MEMORY_RECORD_VALUE_MAX_CHARS = 800;
export const MEMORY_RECORD_DETAIL_MAX_CHARS = 500;
export const MEMORY_RECORD_MAX_ACTIVE_PER_SCOPE = 500;
const KEY_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;

// A write the store refused (bad key or value, unknown record, full scope). Its message is meant
// for whoever made the write, so callers can pass it on as is.
export class MemoryRecordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MemoryRecordError";
  }
}

export const MEMORY_RECORD_TYPE_LABELS: Record<MemoryRecordType, string> = {
  decision: "Decisions",
  instruction: "Instructions and preferences",
  constraint: "Constraints and targets",
  resource: "Resources",
  fact: "Facts",
  procedure: "Procedures",
  ruled_out: "Ruled out",
  open_question: "Open questions"
};

// What a new record is when the writer doesn't say: the points an agent must never miss are pinned.
const PINNED_BY_DEFAULT: ReadonlySet<MemoryRecordType> = new Set(["decision", "instruction", "constraint", "resource", "ruled_out"]);

export function isPinnedByDefault(type: MemoryRecordType): boolean {
  return PINNED_BY_DEFAULT.has(type);
}

export interface MemoryRecord {
  id: string;
  key: string;
  scope: MemoryRecordScope;
  type: MemoryRecordType;
  value: string;
  pinned: boolean;
  source: MemoryRecordSource;
  sourceDetail: string | null;
  sourceTaskId: string | null;
  sourceUserId: string | null;
  link: string | null;
  status: MemoryRecordStatus;
  version: number;
  retiredReason: string | null;
  projectId: string | null;
  taskId: string | null;
  createdAt: string;
  updatedAt: string;
}

// Lowercase words joined by dashes, dots or underscores, such as `release-branch` or `api.rate-limit`.
export function normalizeMemoryRecordKey(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/\s+/g, "-");
  if (key.length === 0 || key.length > MEMORY_RECORD_KEY_MAX_CHARS || !KEY_PATTERN.test(key)) {
    throw new MemoryRecordError(`A record key is 1 to ${MEMORY_RECORD_KEY_MAX_CHARS} lowercase letters, digits, dashes, dots or underscores, starting with a letter or digit.`);
  }
  return key;
}

export function normalizeMemoryRecordValue(raw: string): string {
  const value = raw.trim();
  if (value.length === 0) throw new MemoryRecordError("A record needs a value.");
  if (value.length > MEMORY_RECORD_VALUE_MAX_CHARS) {
    throw new MemoryRecordError(`A record value is at most ${MEMORY_RECORD_VALUE_MAX_CHARS} characters; put longer detail in a topic file and link it.`);
  }
  return value;
}

export function normalizeMemoryRecordDetail(raw: string | null | undefined): string | null {
  const value = raw?.trim() ?? "";
  if (value.length === 0) return null;
  return value.length > MEMORY_RECORD_DETAIL_MAX_CHARS ? value.slice(0, MEMORY_RECORD_DETAIL_MAX_CHARS) : value;
}

export interface MemoryRecordQueryInput {
  // Matched by meaning and by words; null lists records by key.
  query: string | null;
  scope: MemoryRecordScope | "all";
  types: MemoryRecordType[] | null;
  keys: string[] | null;
  // Superseded and retired versions too, for a key's history.
  includeInactive: boolean;
  limit: number;
}

export interface MemoryRecordQueryOutput {
  // How the query was matched: by meaning and words, by words only (no embeddings), or as a listing.
  match: "meaning_and_words" | "words" | "listing";
  records: MemoryRecord[];
}

// A write from an agent tool; the control plane adds the task and workspace it came from.
export interface MemoryRecordSetInput {
  key: string;
  scope: MemoryRecordScope;
  type: MemoryRecordType | null;
  value: string | null;
  pinned: boolean | null;
  source: MemoryRecordSource;
  sourceDetail: string | null;
  link: string | null;
}

export interface MemoryRecordSetOutput {
  change: "created" | "updated" | "unchanged";
  record: MemoryRecord;
}

export interface MemoryRecordRetireInput {
  key: string;
  scope: MemoryRecordScope;
  reason: string;
}
