import { selectRolloverSeedItems } from "../context-management-v2/rollover-seed.js";
import { resetV2ContextWindow } from "./context-window.js";
import { reconstructResponseInputItems } from "./utils.js";
import {
  assertIdleCompactionNotExpired,
  isIdleCompactionRun,
  runIdleCompaction,
  type IdleCompactionResult
} from "./idle-compaction.js";
import { runAgentStepLoop } from "./loop.js";
import type { AgentExecutionContext } from "./execution-types.js";

// The task goes back to the status it had before the compaction was requested.
async function finishCompactOnlyRun(execution: AgentExecutionContext): Promise<void> {
  await execution.prepared.control.complete({
    kind: "status",
    status: execution.job.restoreStatus ?? "awaiting_input"
  });
}

function describeIdleCompaction(result: IdleCompactionResult): string {
  if (result.notesTurn === "completed") return "Idle context compaction completed.";
  if (result.notesTurn === "skipped") {
    return "Idle context compaction rolled the window over without a notes turn: no live model session held the conversation.";
  }
  return `Idle context compaction rolled the window over without new notes after a model error: ${result.errorMessage}`;
}

export async function maybeHandleCompactOnlyRun(execution: AgentExecutionContext): Promise<boolean> {
  if (execution.job.mode !== "compact_only") {
    return false;
  }
  if (isIdleCompactionRun(execution.job)) {
    assertIdleCompactionNotExpired(execution.job);
  }

  if (execution.job.contextAction === "clear") {
    if (!execution.manualClearItems) {
      throw new Error("Manual clear history was not prepared.");
    }
    const reconstructedItems = reconstructResponseInputItems(execution.manualClearItems, { omitReasoning: true });
    await resetV2ContextWindow(execution, "manual_clear", reconstructedItems);
    await execution.prepared.control.emitEvent("log", {
      message: "Context cleared and reconstructed.",
      trigger: "manual",
      contextAction: "clear",
      reasoningItemsOmitted: true,
      itemCount: reconstructedItems.length
    });
    await finishCompactOnlyRun(execution);
    return true;
  }

  if (execution.job.contextAction === "idle") {
    const result = await runIdleCompaction(execution, runAgentStepLoop);
    await execution.prepared.control.emitEvent("log", { message: describeIdleCompaction(result), trigger: "idle" });
    await finishCompactOnlyRun(execution);
    return true;
  }

  await resetV2ContextWindow(
    execution,
    "manual",
    selectRolloverSeedItems(execution.state.dispatchState.conversationItems, { replies: true })
  );
  await execution.prepared.control.emitEvent("log", {
    message: "Context compaction completed.",
    trigger: "manual"
  });
  await finishCompactOnlyRun(execution);
  return true;
}
