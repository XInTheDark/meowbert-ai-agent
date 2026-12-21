import type { ModelUsageCounts } from "@meowbert/shared";
import type { AgyRequestUsageSource } from "./agy-conversation-store.js";
import type { AgyRequestUsage } from "./agy-step-usage.js";

/** One model request, as kept for the cache lifetime monitor. */
export interface AgyRequestSample {
  finishedAt: Date;
  /** Seconds since the previous request of the same ACP session finished; null for the session's first request. */
  idleSeconds: number | null;
  uncachedInputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  outputTokens: number;
}

export interface AgyRequestSampleBatch {
  credentialId: string;
  /** Whether the requests added up to the prompt total ACP returned; null when the prompt ended without one. */
  totalsMatch: boolean | null;
  samples: AgyRequestSample[];
}

export interface AgyUsageSink {
  /** Meters one model request, or the part of a prompt total that no metered request accounts for. */
  onUsage?: (counts: ModelUsageCounts) => Promise<void> | void;
  onRequestSamples?: (batch: AgyRequestSampleBatch) => Promise<void> | void;
}

const TOTAL_WAIT_ATTEMPTS = 3;
const TOTAL_WAIT_INTERVAL_MS = 100;
const COUNT_KEYS = [
  "inputTokens",
  "cachedInputTokens",
  "cacheWriteInputTokens",
  "outputTokens",
  "reasoningTokens"
] as const satisfies ReadonlyArray<keyof ModelUsageCounts>;

function emptyCounts(): ModelUsageCounts {
  return { inputTokens: 0, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: 0, reasoningTokens: 0 };
}

function addCounts(target: ModelUsageCounts, counts: ModelUsageCounts): void {
  for (const key of COUNT_KEYS) target[key] += counts[key];
}

function hasAnyTokens(counts: ModelUsageCounts): boolean {
  return COUNT_KEYS.some((key) => counts[key] > 0);
}

/**
 * Meters an ACP session request by request while its prompts run, then settles each prompt against
 * the total ACP returns. Whatever the requests did not cover is metered as one remainder, so a prompt
 * is charged its total exactly once however much of the store could be read.
 */
export class AgyPromptUsageReporter {
  private source: AgyRequestUsageSource | null = null;
  private sink: AgyUsageSink = {};
  private queue: Promise<void> = Promise.resolve();
  private metered = emptyCounts();
  private samples: AgyRequestSample[] = [];
  private previousFinishedAtMs: number | null = null;
  private sourceHasYieldedRequests = false;
  // Set once requests add up to more than a prompt total: the store no longer means what this reader
  // assumes, so the rest of the session is metered from prompt totals alone.
  private requestReadsDisabled = false;
  private closed = false;

  constructor(private readonly credentialId: string) {}

  attachSource(source: AgyRequestUsageSource | null): void {
    this.source = source;
  }

  /**
   * Attaches the store of a reopened session. The requests it already holds were metered before the
   * session closed, so they are skipped; the last of them still dates the idle gap of the next one.
   */
  async attachResumedSource(source: AgyRequestUsageSource): Promise<void> {
    const existing = await source.readNewRequests();
    if (existing.length > 0) this.sourceHasYieldedRequests = true;
    for (const request of existing) {
      this.previousFinishedAtMs = Math.max(this.previousFinishedAtMs ?? 0, request.finishedAtMs);
    }
    this.source = source;
  }

  setSink(sink: AgyUsageSink): void {
    this.sink = sink;
  }

  /** agy signalled a finished model request, so its usage can be read without waiting for the prompt to end. */
  noteRequestFinished(): void {
    void this.enqueue(() => this.meterNewRequests());
  }

  /** Settles the prompt that just ended against the total ACP returned for it. */
  finishPrompt(total: ModelUsageCounts | null): Promise<void> {
    return this.enqueue(async () => {
      try {
        if (total) await this.waitForRequestsUpTo(total);
        else await this.meterNewRequests();
        const totalsMatch = total ? await this.settleAgainstTotal(total) : null;
        await this.flushSamples(totalsMatch);
      } finally {
        this.metered = emptyCounts();
      }
    });
  }

  /** Meters what a session that ends without a prompt result has recorded so far. Call before its store is removed. */
  close(): Promise<void> {
    return this.enqueue(async () => {
      await this.meterNewRequests();
      this.closed = true;
      await this.flushSamples(null);
    });
  }

  private enqueue(task: () => Promise<void>): Promise<void> {
    const next = this.queue.then(task).catch((error) => {
      console.warn("[agy-acp] Failed to report Antigravity usage", {
        error: error instanceof Error ? error.message : String(error)
      });
    });
    this.queue = next;
    return next;
  }

  private async meterNewRequests(): Promise<void> {
    if (!this.source || this.requestReadsDisabled || this.closed) return;
    for (const request of await this.source.readNewRequests()) {
      this.sourceHasYieldedRequests = true;
      this.samples.push(this.toSample(request));
      this.previousFinishedAtMs = Math.max(this.previousFinishedAtMs ?? 0, request.finishedAtMs);
      try {
        await this.sink.onUsage?.(request.counts);
        addCounts(this.metered, request.counts);
      } catch (error) {
        console.warn("[agy-acp] Failed to meter Antigravity request usage", {
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }

  private toSample(request: AgyRequestUsage): AgyRequestSample {
    return {
      finishedAt: new Date(request.finishedAtMs),
      idleSeconds: this.previousFinishedAtMs === null
        ? null
        : Math.max(0, (request.startedAtMs - this.previousFinishedAtMs) / 1000),
      uncachedInputTokens: request.uncachedInputTokens,
      cachedInputTokens: request.counts.cachedInputTokens,
      cacheWriteInputTokens: request.counts.cacheWriteInputTokens,
      outputTokens: request.counts.outputTokens
    };
  }

  // agy can return the prompt result a moment before it records the last request. A store that has
  // never yielded a request is not waited on.
  private async waitForRequestsUpTo(total: ModelUsageCounts): Promise<void> {
    for (let attempt = 1; ; attempt += 1) {
      await this.meterNewRequests();
      const complete = this.metered.inputTokens >= total.inputTokens && this.metered.outputTokens >= total.outputTokens;
      if (complete || attempt >= TOTAL_WAIT_ATTEMPTS || !this.canReadMoreRequests()) return;
      await new Promise<void>((resolve) => setTimeout(resolve, TOTAL_WAIT_INTERVAL_MS));
    }
  }

  private canReadMoreRequests(): boolean {
    return this.sourceHasYieldedRequests && !this.requestReadsDisabled && !this.closed;
  }

  private async settleAgainstTotal(total: ModelUsageCounts): Promise<boolean> {
    const remainder = emptyCounts();
    let exceeded = false;
    for (const key of COUNT_KEYS) {
      remainder[key] = Math.max(0, total[key] - this.metered[key]);
      if (this.metered[key] > total[key]) exceeded = true;
    }
    if (exceeded) {
      this.requestReadsDisabled = true;
      console.warn("[agy-acp] Antigravity per-request usage exceeded the prompt total; using prompt totals for this session", {
        metered: this.metered,
        total
      });
    }
    const hasRemainder = hasAnyTokens(remainder);
    if (hasRemainder) await this.sink.onUsage?.(remainder);
    return !exceeded && !hasRemainder;
  }

  private async flushSamples(totalsMatch: boolean | null): Promise<void> {
    const samples = this.samples;
    this.samples = [];
    if (samples.length === 0) return;
    await this.sink.onRequestSamples?.({ credentialId: this.credentialId, totalsMatch, samples });
  }
}
