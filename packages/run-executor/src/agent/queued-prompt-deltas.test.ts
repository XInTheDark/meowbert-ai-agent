import { describe, expect, it, vi } from "vitest";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { AgentExecutionContext } from "./execution-types.js";
import {
  appendPromptEnvelopeDelta,
  createPromptEnvelope,
  promptEnvelopeToPrefixItems,
  sealPromptEnvelope
} from "./prompt-envelope.js";
import { appendQueuedPromptDeltas } from "./queued-prompt-deltas.js";

// Notes written to the context history carry an id marker; the tests compare the note text.
function withoutHistoryIds(items: ResponseInputItem[]): ResponseInputItem[] {
  return items.map((item) => {
    const content = (item as { content?: unknown }).content;
    return typeof content === "string"
      ? { ...item, content: content.replace(/\n\[id: [^\]]+\]$/, "") } as ResponseInputItem
      : item;
  });
}

function createExecution(conversationItems: ResponseInputItem[]) {
  const promptEnvelope = createPromptEnvelope("Base prompt.");
  const runPersistedItems: ResponseInputItem[] = [];
  const recordItems = vi.fn(async () => {});
  const execution = {
    promptEnvelope,
    prepared: { control: { context: { recordItems } } },
    state: {
      contextManagement: { version: "v2", taskId: "task", windowId: "window", contextNodeId: "node" },
      dispatchState: { conversationItems, runPersistedItems }
    }
  } as unknown as AgentExecutionContext;
  return { execution, promptEnvelope, conversationItems, runPersistedItems, recordItems };
}

describe("appendQueuedPromptDeltas", () => {
  it("keeps the sealed prefix unchanged and appends later notes to the conversation", async () => {
    const { execution, promptEnvelope, conversationItems } = createExecution([{ role: "user", content: "Hi" }]);
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "project-master", content: "Setup note." });
    sealPromptEnvelope(promptEnvelope);
    const prefixBefore = promptEnvelopeToPrefixItems(promptEnvelope);

    appendPromptEnvelopeDelta(promptEnvelope, { reason: "canvas", content: "Canvas created." });
    await appendQueuedPromptDeltas(execution);

    expect(promptEnvelopeToPrefixItems(promptEnvelope)).toEqual(prefixBefore);
    expect(withoutHistoryIds(conversationItems)).toEqual([
      { role: "user", content: "Hi" },
      { role: "system", content: "Canvas created." }
    ]);
  });

  it("does not repeat an unchanged per-step notice", async () => {
    const { execution, promptEnvelope, conversationItems } = createExecution([]);
    sealPromptEnvelope(promptEnvelope);

    for (let step = 0; step < 3; step += 1) {
      appendPromptEnvelopeDelta(promptEnvelope, { reason: "computer", content: "Computer unavailable." });
      appendPromptEnvelopeDelta(promptEnvelope, { reason: "skill_enabled", content: `Skill ${step}.` });
      await appendQueuedPromptDeltas(execution);
    }

    expect(withoutHistoryIds(conversationItems).filter((item) => (item as { content?: string }).content === "Computer unavailable."))
      .toHaveLength(1);
  });

  it("moves a note back into the prefix when a conversation rebuild drops it", async () => {
    const { execution, promptEnvelope, conversationItems } = createExecution([]);
    sealPromptEnvelope(promptEnvelope);
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "skill_enabled", content: "Skill docs." });
    await appendQueuedPromptDeltas(execution);

    conversationItems.splice(0, conversationItems.length, { role: "user", content: "Compacted summary" });
    await appendQueuedPromptDeltas(execution);

    expect(promptEnvelopeToPrefixItems(promptEnvelope)).toContainEqual({ role: "system", content: "Skill docs." });
    expect(conversationItems).toEqual([{ role: "user", content: "Compacted summary" }]);
  });
});

describe("appendQueuedPromptDeltas persistence", () => {
  it("writes every sent note to history, including temporary run guidance", async () => {
    const { execution, promptEnvelope, runPersistedItems, recordItems } = createExecution([]);
    sealPromptEnvelope(promptEnvelope);
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "canvas", content: "Canvas created." });
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "timed-run-finalizing", content: "Wrap up.", runScoped: true });

    await appendQueuedPromptDeltas(execution);

    expect(withoutHistoryIds(runPersistedItems)).toEqual([
      { role: "system", content: "Canvas created." },
      { role: "system", content: "Wrap up." }
    ]);
    expect(recordItems).toHaveBeenCalledOnce();
    expect(recordItems.mock.calls[0]?.[1]).toHaveLength(2);
  });

  it("keeps a persisted note in the conversation when a rebuild reloads it from history", async () => {
    const { execution, promptEnvelope, conversationItems } = createExecution([]);
    sealPromptEnvelope(promptEnvelope);
    appendPromptEnvelopeDelta(promptEnvelope, { reason: "canvas", content: "Canvas created." });
    await appendQueuedPromptDeltas(execution);
    const prefixBefore = promptEnvelopeToPrefixItems(promptEnvelope);

    conversationItems.splice(0, conversationItems.length, { role: "system", content: "Canvas created." });
    await appendQueuedPromptDeltas(execution);

    expect(promptEnvelopeToPrefixItems(promptEnvelope)).toEqual(prefixBefore);
  });
});
