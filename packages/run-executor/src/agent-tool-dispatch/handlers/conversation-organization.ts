import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { turnSummarySchema } from "@meowbert/shared";
import type { ToolDispatchState } from "../types.js";
import type { ToolCallResult } from "../tool-call-result.js";

export function handleConversationOrganization(call: ResponseFunctionToolCall, _state: ToolDispatchState): ToolCallResult {
  throw new Error(`${call.name} has been replaced by update_progress for the unified task Map.`);
}

export function validateOrganizationFinalResponse(input: {
  partial?: boolean | null;
  summary?: string | null;
  outline_review?: string | null;
}, state: ToolDispatchState): void {
  const organization = state.organization;
  if (!organization || input.partial) return;
  if (!turnSummarySchema.safeParse(input.summary).success) {
    throw new Error("Set summary to a plain-text, one-line summary of the exchange, at most 160 characters.");
  }
}
