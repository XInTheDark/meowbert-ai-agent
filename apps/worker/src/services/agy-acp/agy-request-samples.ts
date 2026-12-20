import { ANTIGRAVITY_REQUEST_SAMPLE_RETENTION_DAYS } from "@meowbert/shared";
import { query } from "../../lib/db.js";
import type { AgyRequestSampleBatch } from "./agy-prompt-usage-reporter.js";

const RETENTION_DELETE_LIMIT = 5_000;

/** Stores one prompt's model requests for the admin cache lifetime monitor, in a single insert. */
export async function insertAgyRequestSamples(model: string, batch: AgyRequestSampleBatch): Promise<void> {
  if (batch.samples.length === 0) return;
  await query(
    `INSERT INTO antigravity_request_samples (
       credential_id, model, totals_match, occurred_at, idle_seconds,
       uncached_input_tokens, cached_input_tokens, cache_write_input_tokens, output_tokens
     )
     SELECT $1, $2, $3, sample.*
       FROM unnest($4::timestamptz[], $5::float8[], $6::int[], $7::int[], $8::int[], $9::int[]) AS sample`,
    [
      batch.credentialId,
      model,
      batch.totalsMatch,
      batch.samples.map((sample) => sample.finishedAt.toISOString()),
      batch.samples.map((sample) => sample.idleSeconds),
      batch.samples.map((sample) => sample.uncachedInputTokens),
      batch.samples.map((sample) => sample.cachedInputTokens),
      batch.samples.map((sample) => sample.cacheWriteInputTokens),
      batch.samples.map((sample) => sample.outputTokens)
    ]
  );
}

/** Deletes one bounded batch of samples past the retention period and returns how many went. */
export async function pruneExpiredAgyRequestSamples(): Promise<number> {
  const result = await query(
    `DELETE FROM antigravity_request_samples
      WHERE id IN (
        SELECT id
          FROM antigravity_request_samples
         WHERE occurred_at < now() - make_interval(days => $1)
         ORDER BY occurred_at ASC
         LIMIT $2
      )`,
    [ANTIGRAVITY_REQUEST_SAMPLE_RETENTION_DAYS, RETENTION_DELETE_LIMIT]
  );
  return result.rowCount ?? 0;
}
