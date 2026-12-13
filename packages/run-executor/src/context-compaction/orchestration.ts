import { compactWithNativeBackend } from "./native.js";
import { compactWithSummaryBackend } from "./summary.js";
import {
  buildUsageSnapshot,
  emitContextUsage,
  estimateContextTokens,
  resolveEffectiveCompactionBackend,
  type CompactContextInput,
  type MeasuredModelRequest
} from "./shared.js";

// Compacts a copy of the items without touching the task's conversation or history, for callers that
// keep the result elsewhere (a swarm's shared compacted fork).
export async function prepareCompactedItems(input: CompactContextInput): Promise<CompactContextInput["conversationItems"]> {
  const usageBefore = buildUsageSnapshot({
    usedTokens: estimateContextTokens(input.systemPrompt, input.conversationItems, input.model),
    maxContextTokens: input.maxContextTokens,
    source: "estimate",
    stage: "pre_model_call",
    step: input.step
  });
  const { requestedBackend, backend, fallbackReason } = resolveEffectiveCompactionBackend(input);
  const prepared = backend === "native"
    ? await compactWithNativeBackend({ compactInput: input, usageBefore, requestedBackend })
    : await compactWithSummaryBackend({ compactInput: input, usageBefore, requestedBackend, fallbackReason });
  return prepared.nextItems;
}

export async function emitActualContextUsage(input: {
  control: CompactContextInput["control"];
  step: number;
  maxContextTokens: number;
  inputTokens: number;
  cachedTokens?: number;
  prefixHash?: string;
  promptRevision?: string;
  request?: MeasuredModelRequest;
}): Promise<void> {
  const usage = buildUsageSnapshot({
    usedTokens: input.inputTokens,
    maxContextTokens: input.maxContextTokens,
    source: "actual",
    stage: "post_model_response",
    step: input.step,
    cachedTokens: input.cachedTokens,
    prefixHash: input.prefixHash,
    promptRevision: input.promptRevision
  });

  await emitContextUsage(input.control, usage, input.request);
}
