import { z } from "zod";

export const ANTIGRAVITY_REQUEST_SAMPLE_RETENTION_DAYS = 30;

/** Idle gap ranges, shortest first. A request falls in the first range whose `maxSeconds` is above its gap. */
export const ANTIGRAVITY_IDLE_GAP_BUCKETS = [
  { key: "under_1m", maxSeconds: 60 },
  { key: "1m_5m", maxSeconds: 5 * 60 },
  { key: "5m_15m", maxSeconds: 15 * 60 },
  { key: "15m_30m", maxSeconds: 30 * 60 },
  { key: "30m_60m", maxSeconds: 60 * 60 },
  { key: "over_60m", maxSeconds: null }
] as const;

export type AntigravityIdleGapBucketKey = (typeof ANTIGRAVITY_IDLE_GAP_BUCKETS)[number]["key"];

export const ANTIGRAVITY_CACHE_LIFETIME_WINDOW_DAYS = [1, 7, ANTIGRAVITY_REQUEST_SAMPLE_RETENTION_DAYS] as const;

function isKnownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const antigravityCacheLifetimeQuerySchema = z.object({
  days: z.coerce.number().int().refine(
    (value) => (ANTIGRAVITY_CACHE_LIFETIME_WINDOW_DAYS as readonly number[]).includes(value)
  ).default(7),
  credentialId: z.string().uuid().optional(),
  // Hours of the day in `timeZone`, from `hourFrom` up to but not including `hourTo`.
  hourFrom: z.coerce.number().int().min(0).max(23).optional(),
  hourTo: z.coerce.number().int().min(1).max(24).optional(),
  timeZone: z.string().trim().min(1).max(64).refine(isKnownTimeZone).default("UTC")
}).refine((value) => (value.hourFrom === undefined) === (value.hourTo === undefined))
  .refine((value) => value.hourFrom === undefined || value.hourTo === undefined || value.hourFrom < value.hourTo);

export type AntigravityCacheLifetimeQuery = z.infer<typeof antigravityCacheLifetimeQuerySchema>;

export interface AntigravityCacheLifetimeBucket {
  key: AntigravityIdleGapBucketKey;
  requests: number;
  /** Prompt tokens of those requests: uncached, cached and cache-write together. */
  inputTokens: number;
  cachedInputTokens: number;
}

export interface AntigravityCacheLifetimeModel {
  model: string;
  /** The model's configured prompt-cache lifetime. Parked sessions are closed after it, so longer gaps are never sampled. */
  promptCacheTtlSeconds: number;
  /** One entry per idle gap range, in the order of `ANTIGRAVITY_IDLE_GAP_BUCKETS`. */
  buckets: AntigravityCacheLifetimeBucket[];
}

export interface AntigravityCacheLifetimeReport {
  days: number;
  models: AntigravityCacheLifetimeModel[];
  /** Requests in the window whose prompt did not add up to the total Antigravity returned for it. */
  unmatchedRequests: number;
}

/** Share of a bucket's prompt tokens served from cache, from 0 to 1; null for a bucket with no tokens. */
export function antigravityCacheHitRate(bucket: Pick<AntigravityCacheLifetimeBucket, "inputTokens" | "cachedInputTokens">): number | null {
  return bucket.inputTokens > 0 ? bucket.cachedInputTokens / bucket.inputTokens : null;
}
