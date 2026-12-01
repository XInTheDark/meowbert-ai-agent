// Memory records: settled points kept as rows, one current version per key and scope. Pinned
// records are loaded into every run; the rest are found with memory_query. Documents (overviews,
// how things work, specs) stay as Markdown files in .memory. In an Agent Swarm, swarm records are
// the board the leader and its lanes share.

// workspace: every project. project: one project. task: one task (a swarm lane's own records).
// swarm: one Agent Swarm, shared by its leader and every lane.
export const MEMORY_RECORD_SCOPES = ["workspace", "project", "task", "swarm"] as const;
export type MemoryRecordScope = (typeof MEMORY_RECORD_SCOPES)[number];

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

export interface MemoryRecord {
  id: string;
  key: string;
  scope: MemoryRecordScope;
  value: string;
  pinned: boolean;
  // Who or what the point came from, such as the user, a task's work or a check that was run.
  source: string;
  link: string | null;
  // Swarm records: the lane (or the leader) responsible for it.
  ownerTaskId: string | null;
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
    throw new MemoryRecordError(`A record value is at most ${MEMORY_RECORD_VALUE_MAX_CHARS} characters; put longer detail in a file and link it.`);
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
  value: string | null;
  pinned: boolean | null;
  source: string;
  link: string | null;
  // Swarm records only: a lane_id, "me" or "none"; null keeps the current owner.
  owner: string | null;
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
