import type { ResponseInputItem } from "openai/resources/responses/responses";
import { recordContextItems, resolveContextManagementState } from "../context-management-v2/window.js";
import type { RunContextStore } from "../agent/ports/run-control.js";
import type { TaskMessageRow } from "../agent/types.js";
import { restoreForkEnvelope, type ForkSeed, type LaneRunSetup } from "./fork-types.js";

// The lane's own result for the split call, written with its first message when it was forked.
export function findLaneForkOutput(messages: TaskMessageRow[]): ResponseInputItem | null {
  for (const message of messages) {
    const content = message.content_json as { swarm_fork_output?: ResponseInputItem } | null;
    if (message.role === "user" && content?.swarm_fork_output) return content.swarm_fork_output;
  }
  return null;
}

// Reasoning and compaction items are encrypted for the provider that produced them.
const PROVIDER_ENCRYPTED_ITEM_TYPES = new Set(["reasoning", "compaction"]);

// A lane on a different model than its parent (a router pick) inherits the messages and tool calls but
// not the parent's encrypted items, which only the parent's provider can read. It shares no cache anyway.
export function inheritedItems(seed: Pick<ForkSeed, "items" | "capabilities">, runtimeModel: string): ResponseInputItem[] {
  const items = structuredClone(seed.items);
  if (seed.capabilities.runtime.model === runtimeModel) return items;
  return items.filter((item) => !PROVIDER_ENCRYPTED_ITEM_TYPES.has(String((item as { type?: string }).type)));
}

// Forked lanes never go through normal run setup: every run, resumes included, uses the seed's
// envelope and its window items exactly as stored, with no window notes prepended and no live state
// appended, so the prefix stays identical across the lane's runs and to its parent's up to the fork.
// Fresh split lanes (capabilities.fresh) return null so they go through normal run setup instead.
export async function prepareLaneRun(input: {
  contextStore: RunContextStore;
  taskId: string;
  seed: ForkSeed | null;
  messages: TaskMessageRow[];
  branchLeafMessageId: string | null;
  runtimeModel: string;
}): Promise<LaneRunSetup | null> {
  const { seed } = input;
  if (!seed) throw new Error("This lane's fork is no longer available.");
  if (seed.capabilities.fresh === true) return null;
  const resolved = await resolveContextManagementState(input.contextStore, {
    taskId: input.taskId,
    requestedVersion: "v2",
    runtimeModel: input.runtimeModel,
    branchLeafMessageId: input.branchLeafMessageId,
    seedItems: []
  });
  if (resolved.state.version !== "v2") throw new Error("Agent Swarm lanes need context management v2.");
  let conversationItems = resolved.conversationItems;
  if (conversationItems.length === 0) {
    const forkOutput = findLaneForkOutput(input.messages);
    if (!forkOutput) throw new Error("This lane has no fork result to start from.");
    conversationItems = [...inheritedItems(seed, input.runtimeModel), forkOutput];
    await recordContextItems(input.contextStore, resolved.state, conversationItems, { preserveItems: true });
  }
  return {
    seed,
    promptEnvelope: restoreForkEnvelope(seed.envelope),
    contextManagement: resolved.state,
    conversationItems
  };
}
