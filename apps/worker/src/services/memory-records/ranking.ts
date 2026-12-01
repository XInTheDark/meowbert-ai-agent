import type { MemoryRecord } from "@meowbert/shared";

// Ranking for memory_query. Keyword matching always works; meaning matching joins it when the
// Memory embedding model is available, and the two orders are merged with Reciprocal Rank Fusion.
const RRF_K = 60;

function tokens(text: string): string[] {
  return text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((token) => token.length > 1);
}

// Share of query words found in the record's key or value, with prefixes counted ("deploy" finds
// "deployment"); a match on the key counts double.
export function keywordScore(query: string, record: Pick<MemoryRecord, "key" | "value">): number {
  const wanted = [...new Set(tokens(query))];
  if (wanted.length === 0) return 0;
  const keyTokens = tokens(record.key);
  const valueTokens = tokens(record.value);
  const matches = (candidates: string[], word: string) => candidates.some((token) => token === word || token.startsWith(word));
  const score = wanted.reduce((sum, word) => sum + (matches(keyTokens, word) ? 2 : matches(valueTokens, word) ? 1 : 0), 0);
  return score / (wanted.length * 2);
}

export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length !== right.length || left.length === 0) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index]! * right[index]!;
    leftNorm += left[index]! * left[index]!;
    rightNorm += right[index]! * right[index]!;
  }
  return leftNorm === 0 || rightNorm === 0 ? 0 : dot / Math.sqrt(leftNorm * rightNorm);
}

export interface RankedRecord<T> {
  item: T;
  score: number;
}

// Merges ranked lists of ids; an item in both lists ranks above one found by only one.
export function fuseRankings(rankings: string[][]): Map<string, number> {
  const fused = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => fused.set(id, (fused.get(id) ?? 0) + 1 / (RRF_K + index + 1)));
  }
  return fused;
}

// Similarity scales differ between embedding models, so the floor is relative to the best match:
// records far below it are unrelated and would only pad the result.
const MEANING_FLOOR_OF_BEST = 0.8;

function meaningRanking(similarities: Map<string, number>, limit: number): string[] {
  const ranked = [...similarities.entries()].filter(([, score]) => score > 0).sort((left, right) => right[1] - left[1]);
  const floor = (ranked[0]?.[1] ?? 0) * MEANING_FLOOR_OF_BEST;
  return ranked.filter(([, score]) => score >= floor).slice(0, limit).map(([id]) => id);
}

export function rankRecords<T extends Pick<MemoryRecord, "id" | "key" | "value">>(input: {
  query: string;
  records: T[];
  // Cosine similarity per record id, when meaning matching is available.
  similarities: Map<string, number> | null;
  limit: number;
}): Array<RankedRecord<T>> {
  const keyword = input.records
    .map((record) => ({ id: record.id, score: keywordScore(input.query, record) }))
    .filter((entry) => entry.score > 0)
    .sort((left, right) => right.score - left.score)
    .map((entry) => entry.id);
  const semantic = input.similarities ? meaningRanking(input.similarities, input.limit) : [];
  const fused = fuseRankings([keyword, semantic]);
  const byId = new Map(input.records.map((record) => [record.id, record]));
  return [...fused.entries()]
    .sort((left, right) => right[1] - left[1])
    .slice(0, input.limit)
    .flatMap(([id, score]) => {
      const item = byId.get(id);
      return item ? [{ item, score }] : [];
    });
}
