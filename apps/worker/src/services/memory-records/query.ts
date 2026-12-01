import {
  MEMORY_RECORD_COLUMNS,
  normalizeMemoryRecordKey,
  toMemoryRecord,
  VISIBLE_RECORDS_PREDICATE,
  visibilityParams,
  type MemoryRecordQueryInput,
  type MemoryRecordQueryOutput,
  type MemoryRecordVisibility
} from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { scoreByMeaning, type EmbeddedCandidate } from "./embeddings.js";
import { rankRecords } from "./ranking.js";

// Enough for any real scope; a query ranks within this set.
const MAX_CANDIDATES = 2_000;
const SCOPE_ORDER = { task: 0, project: 1, workspace: 2 } as const;

async function loadCandidates(visibility: MemoryRecordVisibility, input: MemoryRecordQueryInput): Promise<EmbeddedCandidate[]> {
  const params: unknown[] = [...visibilityParams(visibility)];
  const filters: string[] = [];
  if (!input.includeInactive) filters.push("status = 'active'");
  if (input.scope !== "all") filters.push(`scope = $${params.push(input.scope)}`);
  if (input.types && input.types.length > 0) filters.push(`type = ANY($${params.push(input.types)}::text[])`);
  if (input.keys && input.keys.length > 0) filters.push(`key = ANY($${params.push(input.keys.map(normalizeMemoryRecordKey))}::text[])`);
  const result = await query<Record<string, unknown>>(
    `SELECT ${MEMORY_RECORD_COLUMNS}, embedding, embedding_config_hash
       FROM memory_records
      WHERE ${VISIBLE_RECORDS_PREDICATE}${filters.map((filter) => ` AND ${filter}`).join("")}
      ORDER BY key, version DESC
      LIMIT ${MAX_CANDIDATES}`,
    params
  );
  return result.rows.map((row) => ({
    record: toMemoryRecord(row),
    embedding: Array.isArray(row.embedding) ? (row.embedding as unknown[]).map(Number) : null,
    configHash: typeof row.embedding_config_hash === "string" ? row.embedding_config_hash : null
  }));
}

export async function queryMemoryRecords(visibility: MemoryRecordVisibility, input: MemoryRecordQueryInput): Promise<MemoryRecordQueryOutput> {
  const candidates = await loadCandidates(visibility, input);
  const text = input.query?.trim() ?? "";
  if (text.length === 0) {
    const records = candidates.map((candidate) => candidate.record)
      .sort((left, right) => SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope] || left.key.localeCompare(right.key) || right.version - left.version);
    return { match: "listing", records: records.slice(0, input.limit) };
  }
  const similarities = await scoreByMeaning(text, candidates);
  const ranked = rankRecords({ query: text, records: candidates.map((candidate) => candidate.record), similarities, limit: input.limit });
  return { match: similarities ? "meaning_and_words" : "words", records: ranked.map((entry) => entry.item) };
}
