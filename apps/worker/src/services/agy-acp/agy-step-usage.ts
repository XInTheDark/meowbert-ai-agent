import type { ModelUsageCounts } from "@meowbert/shared";
import { protoMessage, protoUint, readProtoFields, type ProtoFields } from "./proto-wire.js";

/** Token usage and timing of one model request, as agy records it for a finished step. */
export interface AgyRequestUsage {
  stepIndex: number;
  counts: ModelUsageCounts;
  uncachedInputTokens: number;
  startedAtMs: number;
  finishedAtMs: number;
}

// Field numbers of agy's step metadata message. agy publishes no schema, so these were read from
// its conversation store (agy 1.5.22) and checked against the totals ACP returns for the same prompt.
const STEP_CREATED_AT = 1;
const STEP_FINISHED_AT = 7;
const STEP_USAGE = 9;
const USAGE_UNCACHED_INPUT_TOKENS = 2;
const USAGE_OUTPUT_TOKENS = 3;
const USAGE_CACHE_WRITE_TOKENS = 4;
const USAGE_CACHE_READ_TOKENS = 5;
const USAGE_THOUGHT_TOKENS = 9;
const TIMESTAMP_SECONDS = 1;
const TIMESTAMP_NANOS = 2;

function readTimestampMs(fields: ProtoFields, fieldNumber: number): number | null {
  const timestamp = protoMessage(fields, fieldNumber);
  const seconds = timestamp ? protoUint(timestamp, TIMESTAMP_SECONDS) : null;
  if (!timestamp || seconds === null) return null;
  return seconds * 1000 + Math.floor((protoUint(timestamp, TIMESTAMP_NANOS) ?? 0) / 1_000_000);
}

/**
 * Decodes a step's metadata into the usage of the model request behind it. Returns null for steps
 * that made no model request, and for requests agy has not finished recording.
 */
export function decodeAgyStepUsage(stepIndex: number, metadata: Uint8Array): AgyRequestUsage | null {
  const step = readProtoFields(metadata);
  const usage = step ? protoMessage(step, STEP_USAGE) : null;
  if (!step || !usage) return null;
  const startedAtMs = readTimestampMs(step, STEP_CREATED_AT);
  const finishedAtMs = readTimestampMs(step, STEP_FINISHED_AT);
  if (startedAtMs === null || finishedAtMs === null) return null;

  const uncachedInputTokens = protoUint(usage, USAGE_UNCACHED_INPUT_TOKENS) ?? 0;
  const cachedInputTokens = protoUint(usage, USAGE_CACHE_READ_TOKENS) ?? 0;
  const cacheWriteInputTokens = protoUint(usage, USAGE_CACHE_WRITE_TOKENS) ?? 0;
  const outputTokens = protoUint(usage, USAGE_OUTPUT_TOKENS) ?? 0;
  const inputTokens = uncachedInputTokens + cachedInputTokens + cacheWriteInputTokens;
  if (inputTokens + outputTokens <= 0) return null;
  return {
    stepIndex,
    counts: {
      inputTokens,
      cachedInputTokens,
      cacheWriteInputTokens,
      outputTokens,
      reasoningTokens: protoUint(usage, USAGE_THOUGHT_TOKENS) ?? 0
    },
    uncachedInputTokens,
    startedAtMs,
    finishedAtMs
  };
}
