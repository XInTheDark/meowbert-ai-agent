import type { ResponseInputItem } from "openai/resources/responses/responses";
import { createApplyPatchCallOutput } from "../agent/apply-patch.js";
import { describeRunDeadline } from "../agent/run-deadline.js";
import { getContextWindowTokenStatus } from "../context-management-v2/token-usage.js";
import type { ToolCallResult } from "./tool-call-result.js";
import type { ToolDispatchState } from "./types.js";

const TOOL_OUTPUT_INPUT_FIELDS = new Map<string, readonly string[]>([
  ["run_shell", ["command"]],
  ["computer_local_shell", ["command"]],
  ["memory_search", ["query"]],
  ["history_search", ["query"]],
  ["history_read_item", ["item_id", "call_number"]],
  ["enable_skill", ["skill"]],
  ["view_file_native", ["file_path"]],
  ["view_image", ["file_path"]],
  ["view_pdf_file", ["file_path"]],
  ["notes_read_file", ["path"]],
  ["notes_append_to_file", ["path"]],
  ["notes_write_file", ["path"]],
  ["wait", ["seconds"]],
  ["final_response", ["notify", "partial"]]
]);

function formatTokenCount(value: number): string {
  return value.toLocaleString("en-US");
}

const WRAP_UP_NOTICE = "Wrap-up required: You are approaching or have reached the budget limit. Do not start new substantive work. Wrap up current work, verify deliverables, and deliver your response now.";

function isNearRunDeadline(deadline: NonNullable<ToolDispatchState["runDeadline"]>, nowMs: number): boolean {
  const remainingSeconds = (deadline.deadlineAtMs - nowMs) / 1000;
  return remainingSeconds <= Math.min(120, deadline.limitSeconds * 0.2);
}

function buildContextNotice(state: ToolDispatchState): string {
  if (state.omitRoutineToolOutputContext) {
    const urgent: string[] = [];
    const nowMs = Date.now();
    if (state.runDeadline && isNearRunDeadline(state.runDeadline, nowMs)) {
      urgent.push(describeRunDeadline(state.runDeadline, nowMs));
    }
    if (state.budgetTelemetry?.isWrapUpRequired) {
      urgent.push(WRAP_UP_NOTICE);
    }
    return urgent.join(" ");
  }

  const parts: string[] = [];
  const usage = state.contextUsage;
  if (!usage) {
    parts.push("Previous model request context unavailable; the provider returned no input-token usage.");
  } else {
    parts.push(`Model request that produced this tool call: ${usage.usedTokens} / ${usage.maxContextTokens} tokens (${usage.percent}%).`);
  }
  if (state.contextWindowUsage) {
    const { tokensRemaining } = getContextWindowTokenStatus(state.contextWindowUsage, state.conversationItems);
    parts.push(`Tokens left in this context window: ${formatTokenCount(tokensRemaining)}.`);
  }
  if (state.runDeadline) {
    parts.push(describeRunDeadline(state.runDeadline, Date.now()));
  }

  const budget = state.budgetTelemetry;
  if (budget) {
    if (typeof budget.tokenBudget === "number" && budget.tokenBudget > 0) {
      const observed = budget.observedTokenUsage ?? 0;
      const remaining = budget.tokenBudget - observed;
      parts.push(`Token budget: ${formatTokenCount(observed)} / ${formatTokenCount(budget.tokenBudget)} weighted tokens (${formatTokenCount(Math.max(0, remaining))} remaining).`);
    }
    if (typeof budget.timeBudgetMinutes === "number" && budget.timeBudgetMinutes > 0) {
      const elapsedMinutes = ((budget.elapsedSeconds ?? 0) / 60).toFixed(1);
      const remainingMinutes = (Math.max(0, budget.remainingSeconds ?? 0) / 60).toFixed(1);
      parts.push(`Time budget: ${elapsedMinutes} / ${budget.timeBudgetMinutes} minutes (${remainingMinutes}m remaining).`);
    }
    if (budget.isWrapUpRequired) {
      parts.push(WRAP_UP_NOTICE);
    }
  }

  return parts.join(" ");
}

export function prepareToolOutputForModel(toolName: string, output: unknown): unknown {
  const fields = TOOL_OUTPUT_INPUT_FIELDS.get(toolName);
  if (!fields || typeof output !== "object" || output === null || Array.isArray(output)) {
    return output;
  }

  const preparedOutput = { ...(output as Record<string, unknown>) };
  for (const field of fields) {
    delete preparedOutput[field];
  }
  return preparedOutput;
}

// `callId` adds the call's number as the first key; see context-management-v2/call-numbers.ts.
export function serializeToolOutput(output: unknown, state?: ToolDispatchState, callId?: string): string {
  if (!state) {
    return JSON.stringify(output);
  }

  const callNumber = !state.omitRoutineToolOutputContext && callId ? state.callNumbers?.get(callId) : undefined;
  const numbered = callNumber === undefined ? {} : { call_number: callNumber };
  const context = buildContextNotice(state);
  if (callNumber === undefined && !context) {
    return JSON.stringify(output);
  }
  if (typeof output === "object" && output !== null && !Array.isArray(output)) {
    const outputRecord = output as Record<string, unknown>;
    if (!context || !("context" in outputRecord)) {
      return JSON.stringify({ ...numbered, ...outputRecord, ...(context ? { context } : {}) });
    }
  }

  return JSON.stringify({ ...numbered, result: output, ...(context ? { context } : {}) });
}

export function serializeTextToolOutput(output: string, state: ToolDispatchState, callId?: string): string {
  return serializeToolOutput(output, state, callId);
}

function record(state: ToolDispatchState, items: ResponseInputItem[]): ResponseInputItem[] {
  state.conversationItems.push(...items);
  state.runPersistedItems.push(...items);
  return items;
}

// Records a function call the model made: its output, then anything it shows the model.
export function recordFunctionCallResult(
  state: ToolDispatchState,
  callId: string,
  toolName: string,
  result: ToolCallResult
): ResponseInputItem[] {
  const outputItem: ResponseInputItem = {
    type: "function_call_output",
    call_id: callId,
    output: serializeToolOutput(prepareToolOutputForModel(toolName, result.output), state, callId)
  };
  return record(state, [outputItem, ...(result.shownItems ?? [])]);
}

export function recordCustomToolCallOutput(state: ToolDispatchState, callId: string, output: string): ResponseInputItem[] {
  return record(state, [{
    type: "custom_tool_call_output",
    call_id: callId,
    output: serializeTextToolOutput(output, state, callId)
  } as ResponseInputItem]);
}

export function recordApplyPatchCallOutput(
  state: ToolDispatchState,
  callId: string,
  output: string,
  status: "completed" | "failed"
): ResponseInputItem[] {
  return record(state, [createApplyPatchCallOutput(callId, status, serializeTextToolOutput(output, state, callId))]);
}

export function hasCustomToolOutput(state: ToolDispatchState, callId: string): boolean {
  const hasOutput = (item: ResponseInputItem) => item.type === "custom_tool_call_output" && item.call_id === callId;
  return state.conversationItems.some(hasOutput) || state.runPersistedItems.some(hasOutput);
}

export function hasApplyPatchCallOutput(state: ToolDispatchState, callId: string): boolean {
  const hasOutput = (item: ResponseInputItem) => item.type === "apply_patch_call_output" && item.call_id === callId;
  return state.conversationItems.some(hasOutput) || state.runPersistedItems.some(hasOutput);
}

export function hasFunctionCallOutput(state: ToolDispatchState, callId: string): boolean {
  const hasOutput = (item: ResponseInputItem) => item.type === "function_call_output" && item.call_id === callId;
  return state.conversationItems.some(hasOutput) || state.runPersistedItems.some(hasOutput);
}
