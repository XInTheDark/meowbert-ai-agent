import type { ModelUsageCounts } from "@meowbert/shared";
import { describe, expect, it } from "vitest";
import type { AgyRequestUsageSource } from "./agy-conversation-store.js";
import { AgyPromptUsageReporter, type AgyRequestSampleBatch } from "./agy-prompt-usage-reporter.js";
import type { AgyRequestUsage } from "./agy-step-usage.js";

function request(stepIndex: number, startedAtMs: number, finishedAtMs: number, uncached: number, cached: number, output: number): AgyRequestUsage {
  return {
    stepIndex,
    counts: { inputTokens: uncached + cached, cachedInputTokens: cached, cacheWriteInputTokens: 0, outputTokens: output, reasoningTokens: 0 },
    uncachedInputTokens: uncached,
    startedAtMs,
    finishedAtMs
  };
}

function total(inputTokens: number, cachedInputTokens: number, outputTokens: number): ModelUsageCounts {
  return { inputTokens, cachedInputTokens, cacheWriteInputTokens: 0, outputTokens, reasoningTokens: 0 };
}

function createHarness() {
  const pending: AgyRequestUsage[] = [];
  const source: AgyRequestUsageSource = { readNewRequests: async () => pending.splice(0) };
  const metered: ModelUsageCounts[] = [];
  const batches: AgyRequestSampleBatch[] = [];
  const reporter = new AgyPromptUsageReporter("cred-1");
  reporter.attachSource(source);
  reporter.setSink({
    onUsage: (counts) => { metered.push({ ...counts }); },
    onRequestSamples: (batch) => { batches.push(batch); }
  });
  const meteredInput = () => metered.reduce((sum, counts) => sum + counts.inputTokens, 0);
  return { pending, metered, batches, reporter, meteredInput };
}

describe("AgyPromptUsageReporter", () => {
  it("meters each request while the prompt runs and adds nothing when they match the prompt total", async () => {
    const { pending, metered, batches, reporter } = createHarness();
    pending.push(request(1, 1_000, 6_000, 9460, 0, 267));
    reporter.noteRequestFinished();
    await reporter.finishPrompt(null);
    expect(metered).toHaveLength(1);

    pending.push(request(3, 8_000, 12_000, 2591, 7234, 104), request(5, 72_000, 75_000, 2250, 7776, 172));
    await reporter.finishPrompt(total(9825 + 10026, 15010, 276));

    expect(metered.map((counts) => counts.inputTokens)).toEqual([9460, 9825, 10026]);
    expect(batches.map((batch) => batch.totalsMatch)).toEqual([null, true]);
    expect(batches[0]!.samples[0]).toMatchObject({ idleSeconds: null, uncachedInputTokens: 9460 });
    expect(batches[1]!.samples.map((sample) => sample.idleSeconds)).toEqual([2, 60]);
    expect(batches[1]!.credentialId).toBe("cred-1");
  });

  it("does not meter a reopened session's earlier requests again, and dates the next idle gap from them", async () => {
    const pending: AgyRequestUsage[] = [request(1, 1_000, 6_000, 9460, 0, 267), request(3, 8_000, 12_000, 2591, 7234, 104)];
    const source: AgyRequestUsageSource = { readNewRequests: async () => pending.splice(0) };
    const metered: ModelUsageCounts[] = [];
    const batches: AgyRequestSampleBatch[] = [];
    const reporter = new AgyPromptUsageReporter("cred-1");
    await reporter.attachResumedSource(source);
    reporter.setSink({
      onUsage: (counts) => { metered.push({ ...counts }); },
      onRequestSamples: (batch) => { batches.push(batch); }
    });

    pending.push(request(5, 312_000, 315_000, 2250, 7776, 172));
    await reporter.finishPrompt(total(10_026, 7776, 172));

    expect(metered).toEqual([total(10_026, 7776, 172)]);
    expect(batches[0]!.samples.map((sample) => sample.idleSeconds)).toEqual([300]);
  });

  it("waits briefly for a reopened session's first new request to land in the store before settling", async () => {
    let reads = 0;
    const source: AgyRequestUsageSource = {
      readNewRequests: async () => {
        reads += 1;
        if (reads === 1) return [request(1, 1_000, 6_000, 9460, 0, 267)];
        if (reads === 2) return [];
        if (reads === 3) return [request(3, 126_000, 128_000, 2000, 8000, 150)];
        return [];
      }
    };
    const metered: ModelUsageCounts[] = [];
    const batches: AgyRequestSampleBatch[] = [];
    const reporter = new AgyPromptUsageReporter("cred-1");
    await reporter.attachResumedSource(source);
    reporter.setSink({
      onUsage: (counts) => { metered.push({ ...counts }); },
      onRequestSamples: (batch) => { batches.push(batch); }
    });

    await reporter.finishPrompt(total(10_000, 8000, 150));
    await reporter.close();

    expect(metered).toEqual([total(10_000, 8000, 150)]);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.totalsMatch).toBe(true);
    expect(batches[0]!.samples.map((sample) => sample.idleSeconds)).toEqual([120]);
  });

  it("meters the part of a prompt total that the store did not cover exactly once", async () => {
    const { pending, metered, batches, reporter, meteredInput } = createHarness();
    pending.push(request(1, 1_000, 2_000, 4000, 0, 100));
    await reporter.finishPrompt(total(10_000, 3000, 250));

    expect(meteredInput()).toBe(10_000);
    expect(metered[1]).toEqual(total(6000, 3000, 150));
    expect(batches[0]!.totalsMatch).toBe(false);
  });

  it("meters the whole total when the store yields nothing", async () => {
    const { metered, batches, reporter } = createHarness();
    await reporter.finishPrompt(total(186 + 60, 60, 28));
    expect(metered).toEqual([total(246, 60, 28)]);
    expect(batches).toEqual([]);
  });

  it("stops reading requests for the session once they exceed a prompt total", async () => {
    const { pending, batches, reporter, meteredInput } = createHarness();
    pending.push(request(1, 1_000, 2_000, 5000, 0, 100));
    await reporter.finishPrompt(total(4000, 0, 100));
    expect(batches[0]!.totalsMatch).toBe(false);
    const meteredBefore = meteredInput();

    pending.push(request(3, 3_000, 4_000, 5000, 0, 100));
    await reporter.finishPrompt(total(4000, 0, 100));
    expect(meteredInput() - meteredBefore).toBe(4000);
    expect(batches).toHaveLength(1);
  });

  it("keeps what a killed prompt used, and does not charge it again if its result still arrives", async () => {
    const { pending, batches, reporter, meteredInput } = createHarness();
    pending.push(request(1, 1_000, 2_000, 4000, 0, 100));
    reporter.noteRequestFinished();
    pending.push(request(3, 3_000, 4_000, 1000, 4000, 50));
    await reporter.close();

    expect(meteredInput()).toBe(9000);
    expect(batches).toHaveLength(1);
    expect(batches[0]!.totalsMatch).toBeNull();

    await reporter.finishPrompt(total(9000, 4000, 150));
    expect(meteredInput()).toBe(9000);
  });

  it("recovers cleanly when onUsage fails transiently without dropping tokens or leaking metered counts into the next prompt", async () => {
    const pending: AgyRequestUsage[] = [];
    const source: AgyRequestUsageSource = { readNewRequests: async () => pending.splice(0) };
    const metered: ModelUsageCounts[] = [];
    const batches: AgyRequestSampleBatch[] = [];
    let failFirst = true;
    const reporter = new AgyPromptUsageReporter("cred-1");
    reporter.attachSource(source);
    reporter.setSink({
      onUsage: (counts) => {
        if (failFirst) {
          failFirst = false;
          throw new Error("transient db error");
        }
        metered.push({ ...counts });
      },
      onRequestSamples: (batch) => { batches.push(batch); }
    });

    pending.push(
      request(1, 1_000, 2_000, 3000, 0, 50),
      request(2, 5_000, 6_000, 2000, 1000, 50)
    );
    await reporter.finishPrompt(total(6000, 1000, 100));

    // Request 1 failed to meter so its tokens are recovered in the remainder; request 2 metered directly.
    expect(metered.reduce((sum, counts) => sum + counts.inputTokens, 0)).toBe(6000);
    expect(batches[0]!.samples).toHaveLength(2);

    // Next prompt starts with clean metered counts and keeps per-request reads enabled.
    pending.push(request(3, 16_000, 18_000, 1000, 4000, 40));
    await reporter.finishPrompt(total(5000, 4000, 40));
    expect(batches[1]!.totalsMatch).toBe(true);
    expect(batches[1]!.samples[0]!.idleSeconds).toBe(10);
  });

  it("keeps previousFinishedAtMs monotonic when an earlier step finishes recording after a later step", async () => {
    const { pending, batches, reporter } = createHarness();
    pending.push(request(2, 10_000, 20_000, 1000, 0, 10));
    reporter.noteRequestFinished();
    await reporter.finishPrompt(total(1000, 0, 10));

    // Out-of-order earlier step arrives after step 2, followed by step 3 at t=25s.
    pending.push(
      request(1, 5_000, 8_000, 500, 0, 5),
      request(3, 25_000, 26_000, 500, 1000, 15)
    );
    await reporter.finishPrompt(total(2000, 1000, 20));
    expect(batches[1]!.samples.map((sample) => sample.idleSeconds)).toEqual([0, 5]);
  });
});
