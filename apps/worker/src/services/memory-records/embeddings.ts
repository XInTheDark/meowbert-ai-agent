import { createHash } from "node:crypto";
import { readEmbeddingFeatures, type MemoryRecord } from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { resolveMemoryEmbeddingConfig } from "../memory/embedding-config.js";
import { applyEmbeddingTemplate, embedTexts } from "../memory/indexing.js";
import type { ResolvedMemoryEmbeddingConfig } from "../memory/shared.js";
import { cosineSimilarity } from "./ranking.js";

// Embeddings for Memory records, made with the same model and templates as Memory search. Records
// are embedded when first queried after a write or a config change, a bounded batch at a time.
const MAX_EMBEDS_PER_QUERY = 200;

export interface EmbeddedCandidate {
  record: MemoryRecord;
  embedding: number[] | null;
  configHash: string | null;
}

interface RecordEmbeddingConfig {
  config: ResolvedMemoryEmbeddingConfig;
  // Unlike the Memory index, records are cheap to embed again, so any change to the provider, model
  // or templates makes their stored embeddings stale, not only an admin's re-embed.
  hash: string;
}

export async function resolveRecordEmbeddingConfig(): Promise<RecordEmbeddingConfig | null> {
  const features = await readEmbeddingFeatures(query);
  if (!features.memorySearchEnabled) return null;
  const config = await resolveMemoryEmbeddingConfig();
  if (!config.provider || !config.model) return null;
  const hash = createHash("sha256").update(JSON.stringify({
    index: config.configHash,
    baseUrl: config.provider.baseUrl,
    model: config.model,
    build: config.buildPromptTemplate,
    query: config.queryPromptTemplate
  })).digest("hex");
  return { config, hash };
}

function recordText(record: Pick<MemoryRecord, "key" | "value">): string {
  return `${record.key}: ${record.value}`;
}

async function fillMissingEmbeddings(candidates: EmbeddedCandidate[], embedding: RecordEmbeddingConfig): Promise<void> {
  const missing = candidates.filter((candidate) => candidate.configHash !== embedding.hash || !candidate.embedding).slice(0, MAX_EMBEDS_PER_QUERY);
  if (missing.length === 0) return;
  const { config } = embedding;
  const vectors = await embedTexts(missing.map((candidate) => applyEmbeddingTemplate(config.buildPromptTemplate, recordText(candidate.record))), config);
  const filled = missing.flatMap((candidate, index) => {
    const vector = vectors[index];
    if (!vector) return [];
    candidate.embedding = vector;
    candidate.configHash = embedding.hash;
    return [candidate];
  });
  if (filled.length === 0) return;
  await query(
    `UPDATE memory_records record
        SET embedding = filled.embedding::real[], embedding_config_hash = $3
       FROM unnest($1::uuid[], $2::text[]) AS filled(id, embedding)
      WHERE record.id = filled.id`,
    [filled.map((candidate) => candidate.record.id), filled.map((candidate) => `{${candidate.embedding!.join(",")}}`), embedding.hash]
  );
}

// Similarity of each embedded candidate to the query; null when meaning matching is unavailable.
export async function scoreByMeaning(text: string, candidates: EmbeddedCandidate[]): Promise<Map<string, number> | null> {
  if (candidates.length === 0) return null;
  const embedding = await resolveRecordEmbeddingConfig();
  if (!embedding) return null;
  try {
    await fillMissingEmbeddings(candidates, embedding);
    const [vector] = await embedTexts([applyEmbeddingTemplate(embedding.config.queryPromptTemplate, text)], embedding.config);
    if (!vector) return null;
    return new Map(candidates.flatMap((candidate) =>
      candidate.embedding && candidate.configHash === embedding.hash ? [[candidate.record.id, cosineSimilarity(vector, candidate.embedding)]] : []));
  } catch (error) {
    console.warn(`[memory-records] Meaning search unavailable, matching words only: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
