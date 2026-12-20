import {
  ANTIGRAVITY_IDLE_GAP_BUCKETS,
  resolveIdleCompactionForModel,
  toSafeInteger,
  type AntigravityCacheLifetimeBucket,
  type AntigravityCacheLifetimeModel,
  type AntigravityCacheLifetimeQuery,
  type AntigravityCacheLifetimeReport
} from "@meowbert/shared";
import { query } from "../../lib/db.js";

interface BucketRow {
  model: string;
  bucket: string;
  requests: string | number;
  input_tokens: string | number;
  cached_input_tokens: string | number;
}

// Built from the shared bucket list alone, so the SQL and the response always use the same ranges.
const IDLE_GAP_BUCKET_SQL = `CASE ${ANTIGRAVITY_IDLE_GAP_BUCKETS
  .map((bucket) => bucket.maxSeconds === null
    ? `ELSE '${bucket.key}'`
    : `WHEN idle_seconds < ${bucket.maxSeconds} THEN '${bucket.key}'`)
  .join(" ")} END`;

const SAMPLE_FILTER_SQL = `occurred_at >= now() - make_interval(days => $1)
        AND idle_seconds IS NOT NULL
        AND ($2::uuid IS NULL OR credential_id = $2::uuid)
        AND ($3::int IS NULL OR (
          EXTRACT(hour FROM occurred_at AT TIME ZONE $5)::int >= $3::int
          AND EXTRACT(hour FROM occurred_at AT TIME ZONE $5)::int < $4::int
        ))`;

function sampleFilterParams(input: AntigravityCacheLifetimeQuery): unknown[] {
  return [input.days, input.credentialId ?? null, input.hourFrom ?? null, input.hourTo ?? null, input.timeZone];
}

function loadBucketRows(input: AntigravityCacheLifetimeQuery) {
  return query<BucketRow>(
    `SELECT model,
            ${IDLE_GAP_BUCKET_SQL} AS bucket,
            COUNT(*)::text AS requests,
            SUM(uncached_input_tokens + cached_input_tokens + cache_write_input_tokens)::text AS input_tokens,
            SUM(cached_input_tokens)::text AS cached_input_tokens
       FROM antigravity_request_samples
      WHERE ${SAMPLE_FILTER_SQL}
      GROUP BY model, bucket`,
    sampleFilterParams(input)
  );
}

function loadUnmatchedCount(input: AntigravityCacheLifetimeQuery) {
  return query<{ unmatched: string | number }>(
    `SELECT COUNT(*)::text AS unmatched
       FROM antigravity_request_samples
      WHERE ${SAMPLE_FILTER_SQL}
        AND totals_match = false`,
    sampleFilterParams(input)
  );
}

function buildModel(model: string, rows: BucketRow[], modelMetadata: unknown): AntigravityCacheLifetimeModel {
  const buckets: AntigravityCacheLifetimeBucket[] = ANTIGRAVITY_IDLE_GAP_BUCKETS.map((bucket) => {
    const row = rows.find((candidate) => candidate.bucket === bucket.key);
    return {
      key: bucket.key,
      requests: toSafeInteger(row?.requests),
      inputTokens: toSafeInteger(row?.input_tokens),
      cachedInputTokens: toSafeInteger(row?.cached_input_tokens)
    };
  });
  return {
    model,
    promptCacheTtlSeconds: resolveIdleCompactionForModel(model, modelMetadata).promptCacheTtlSeconds,
    buckets
  };
}

/** Cache hit rate of sampled Antigravity requests, per model and per idle gap before the request. */
export async function getAntigravityCacheLifetimeReport(
  input: AntigravityCacheLifetimeQuery
): Promise<AntigravityCacheLifetimeReport> {
  const [bucketResult, unmatchedResult, settingsResult] = await Promise.all([
    loadBucketRows(input),
    loadUnmatchedCount(input),
    query<{ model_metadata_json: unknown }>("SELECT model_metadata_json FROM platform_settings WHERE id = 1")
  ]);
  const modelMetadata = settingsResult.rows[0]?.model_metadata_json ?? null;
  const modelNames = [...new Set(bucketResult.rows.map((row) => row.model))].sort();
  return {
    days: input.days,
    models: modelNames.map((model) => buildModel(
      model,
      bucketResult.rows.filter((row) => row.model === model),
      modelMetadata
    )),
    unmatchedRequests: toSafeInteger(unmatchedResult.rows[0]?.unmatched)
  };
}
