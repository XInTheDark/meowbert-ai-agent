import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));

import { antigravityCacheLifetimeQuerySchema } from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { getAntigravityCacheLifetimeReport } from "./antigravity-cache-lifetime.js";

const mockedQuery = vi.mocked(query);

function mockDatabase(input: { bucketRows: unknown[]; unmatched: number; modelMetadata: unknown }): void {
  mockedQuery.mockImplementation(async (sql: string) => {
    if (sql.includes("GROUP BY model, bucket")) return { rows: input.bucketRows } as never;
    if (sql.includes("totals_match = false")) return { rows: [{ unmatched: String(input.unmatched) }] } as never;
    if (sql.includes("FROM platform_settings")) return { rows: [{ model_metadata_json: input.modelMetadata }] } as never;
    throw new Error(`Unexpected query: ${sql}`);
  });
}

describe("getAntigravityCacheLifetimeReport", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
  });

  it("lists every idle gap range per model, with each model's configured cache lifetime", async () => {
    mockDatabase({
      bucketRows: [
        { model: "agy-neon", bucket: "under_1m", requests: "40", input_tokens: "400000", cached_input_tokens: "360000" },
        { model: "agy-neon", bucket: "15m_30m", requests: "3", input_tokens: "90000", cached_input_tokens: "9000" },
        { model: "agy-flash", bucket: "1m_5m", requests: "2", input_tokens: "1000", cached_input_tokens: "0" }
      ],
      unmatched: 4,
      modelMetadata: { "agy-neon": { prompt_cache_ttl_seconds: 1800 } }
    });

    const report = await getAntigravityCacheLifetimeReport(antigravityCacheLifetimeQuerySchema.parse({ days: "7" }));

    expect(report.unmatchedRequests).toBe(4);
    expect(report.models.map((model) => model.model)).toEqual(["agy-flash", "agy-neon"]);
    const neon = report.models[1]!;
    expect(neon.promptCacheTtlSeconds).toBe(1800);
    expect(neon.buckets.map((bucket) => bucket.key)).toEqual(["under_1m", "1m_5m", "5m_15m", "15m_30m", "30m_60m", "over_60m"]);
    expect(neon.buckets[0]).toEqual({ key: "under_1m", requests: 40, inputTokens: 400000, cachedInputTokens: 360000 });
    expect(neon.buckets[1]).toEqual({ key: "1m_5m", requests: 0, inputTokens: 0, cachedInputTokens: 0 });
    expect(neon.buckets[3]!.requests).toBe(3);
  });

  it("passes the account and local time-of-day filters to the sample query", async () => {
    mockDatabase({ bucketRows: [], unmatched: 0, modelMetadata: null });
    const credentialId = "11111111-1111-4111-8111-111111111111";

    const report = await getAntigravityCacheLifetimeReport(antigravityCacheLifetimeQuerySchema.parse({
      days: "30", credentialId, hourFrom: "18", hourTo: "24", timeZone: "Asia/Singapore"
    }));

    expect(report).toEqual({ days: 30, models: [], unmatchedRequests: 0 });
    const sampleCall = mockedQuery.mock.calls.find(([sql]) => sql.includes("GROUP BY model, bucket"))!;
    const unmatchedCall = mockedQuery.mock.calls.find(([sql]) => sql.includes("totals_match = false"))!;
    expect(sampleCall[1]).toEqual([30, credentialId, 18, 24, "Asia/Singapore"]);
    expect(unmatchedCall[1]).toEqual([30, credentialId, 18, 24, "Asia/Singapore"]);
  });
});
