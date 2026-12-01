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

export async function resolveRecordEmbeddingConfig(): Promise<ResolvedMemoryEmbeddingConfig | null> {
  const features = await readEmbeddingFeatures(query);
  if (!features.memorySearchEnabled) return null;
  const config = await resolveMemoryEmbeddingConfig();
  return config.provider && config.model ? config : null;
}

function recordText(record: Pick<MemoryRecord, "key" | "value">): string {
  return `${record.key}: ${record.value}`;
}

async function fillMissingEmbeddings(candidates: EmbeddedCandidate[], config: ResolvedMemoryEmbeddingConfig): Promise<void> {
  const missing = candidates.filter((candidate) => candidate.configHash !== config.configHash || !candidate.embedding).slice(0, MAX_EMBEDS_PER_QUERY);
  if (missing.length === 0) return;
  const vectors = await embedTexts(missing.map((candidate) => applyEmbeddingTemplate(config.buildPromptTemplate, recordText(candidate.record))), config);
  await Promise.all(missing.map(async (candidate, index) => {
    candidate.embedding = vectors[index] ?? null;
    candidate.configHash = config.configHash;
    await query("UPDATE memory_records SET embedding = $2::real[], embedding_config_hash = $3 WHERE id = $1", [candidate.record.id, candidate.embedding, config.configHash]);
  }));
}

// Similarity of each embedded candidate to the query; null when meaning matching is unavailable.
export async function scoreByMeaning(text: string, candidates: EmbeddedCandidate[]): Promise<Map<string, number> | null> {
  const config = await resolveRecordEmbeddingConfig();
  if (!config) return null;
  try {
    await fillMissingEmbeddings(candidates, config);
    const [vector] = await embedTexts([applyEmbeddingTemplate(config.queryPromptTemplate, text)], config);
    if (!vector) return null;
    return new Map(candidates.flatMap((candidate) =>
      candidate.embedding && candidate.configHash === config.configHash ? [[candidate.record.id, cosineSimilarity(vector, candidate.embedding)]] : []));
  } catch (error) {
    console.warn(`[memory-records] Meaning search unavailable, matching words only: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
