import { buildContextWindowGuidance } from "../context-management-v2/prompts.js";
import { resolveLongPauseClearSeconds } from "./long-pause-clear.js";
import {
  buildV2WindowDeveloperItems,
  linkContextNodeToVisibleMessage,
  recordContextItems,
  startNewContextWindow
} from "../context-management-v2/window.js";
import { selectRolloverSeedItems } from "../context-management-v2/rollover-seed.js";
import { selectRolloverToolItems } from "../context-management-v2/rollover-tools.js";
import type { ResponseInputItem } from "openai/resources/responses/responses";
import type { AgentExecutionContext } from "./execution-types.js";
import { resetWindowRequestSetup } from "./window-request.js";
import { persistRuntimeNotices } from "./runtime-notices.js";

// The conversation without the developer items a window opens with. A swarm lane's window has none:
// it starts with its parent's history, so the setup cannot be assumed to be a fixed number of items.
export function withoutWindowSetupItems(items: ResponseInputItem[]): ResponseInputItem[] {
  const firstConversationIndex = items.findIndex((item) => (item as { role?: string }).role !== "developer");
  return firstConversationIndex < 0 ? [] : items.slice(firstConversationIndex);
}

// Unless the caller chooses seeds, the new window keeps the user's recent messages: a forced rollover
// can arrive before the agent saved a note, and the current request must survive it.
export async function resetV2ContextWindow(
  execution: AgentExecutionContext,
  reason: string,
  seedItems?: ResponseInputItem[]
): Promise<void> {
  const context = execution.state.contextManagement;
  seedItems ??= [
    ...selectRolloverSeedItems(execution.state.dispatchState.conversationItems, { replies: false }),
    ...selectRolloverToolItems(execution.state.dispatchState.conversationItems, context.windowId, reason === "model_fallback")
  ];
  await persistRuntimeNotices(execution);
  const { control } = execution.prepared;
  const tokenEstimate = execution.state.dispatchState.contextUsage?.usedTokens ?? null;
  const persistedItems = [...execution.state.dispatchState.runPersistedItems];
  const checkpointMessageId = await control.appendMessage({
    role: "system",
    content: {
      kind: "context_checkpoint",
      action: "rollover",
      reason,
      checkpoint: `Context window rollover (${reason}). Conversation items archived to context history.`,
      ...(persistedItems.length > 0 ? { response_items: persistedItems } : {})
    },
    parentMessageId: execution.state.currentLeafMessageId
  });
  execution.state.currentLeafMessageId = checkpointMessageId;
  await control.selectBranch(checkpointMessageId);
  execution.state.dispatchState.runPersistedItems.length = 0;

  const next = await startNewContextWindow(control.context, {
    state: context,
    branchLeafMessageId: checkpointMessageId,
    reason
  });
  await linkContextNodeToVisibleMessage(control.context, {
    state: next,
    visibleMessageId: checkpointMessageId
  });
  execution.state.contextManagement = next;
  // Once a lane leaves its first window, it no longer shares its parent's fork prefix or frozen tools.
  execution.laneSeed = null;
  resetWindowRequestSetup(execution);
  execution.state.dispatchState.pendingContextV2Reset = false;
  const windowDeveloperItems = await buildV2WindowDeveloperItems(control.context, {
    state: next,
    agentName: execution.prepared.runtimeAgentId ?? "main"
  });
  execution.state.dispatchState.conversationItems.splice(
    0,
    execution.state.dispatchState.conversationItems.length,
    ...windowDeveloperItems,
    { role: "developer", content: buildContextWindowGuidance({
      historySearch: execution.prepared.historySearchEnabled,
      historyFiles: execution.prepared.isProjectMaster !== true,
      clearAfterPauseSeconds: resolveLongPauseClearSeconds(execution.prepared),
      replaceCalls: execution.prepared.runtimeModelType !== "agy_acp"
    }) },
    ...seedItems
  );
  await recordContextItems(control.context, next, seedItems);
  execution.state.dispatchState.contextUsage = null;
  execution.state.dispatchState.contextWindowUsage = null;
  execution.state.lastActualContextUsage = null;
  execution.state.lastModelRequestStartedAtMs = null;
  execution.state.hasActualContextUsage = false;
  console.info("[context-management-v2]", JSON.stringify({
    version: "v2",
    rolloverReason: reason,
    itemCount: execution.state.dispatchState.conversationItems.length,
    tokenEstimate
  }));
}
