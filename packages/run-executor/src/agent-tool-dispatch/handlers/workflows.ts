import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import {
  SUBMIT_RESPONSE_TOOL_NAME,
  SUBMIT_REVIEW_TOOL_NAME,
  submitResponseArgumentsSchema,
  submitReviewArgumentsSchema
} from "../../agent-tools/index.js";
import { parseToolArguments } from "../../agent/utils.js";
import { finishBuiltinToolFailure, finishBuiltinToolSuccess, startBuiltinToolExecution } from "../events.js";
import { toolErrorResult, type ToolCallResult } from "../tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { rethrowIfTaskCancelled, summarizeToolEventValue } from "../utils.js";

export async function handleSubmitResponse(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(SUBMIT_RESPONSE_TOOL_NAME, outputItem.arguments, submitResponseArgumentsSchema);
  if (!parsed.ok) {
    return toolErrorResult(parsed.error);
  }

  const execution = await startBuiltinToolExecution(ctx, state, outputItem, {
    inputLabel: "Submission",
    inputText: parsed.value.message
  });

  if (!ctx.workflowActions?.submitLongHorizonResponse) {
    return finishBuiltinToolFailure(ctx, execution, "submit_response is not available in this run.");
  }

  try {
    const result = await ctx.workflowActions.submitLongHorizonResponse(parsed.value.message);
    const finished = await finishBuiltinToolSuccess(ctx, execution, {
      ok: true,
      round_no: result.roundNo,
      reviewer_task_ids: result.reviewerTaskIds
    });
    return { ...finished, workflowPause: { kind: "long_horizon_submitted" } };
  } catch (error) {
    rethrowIfTaskCancelled(error);
    const message = error instanceof Error ? error.message : String(error);
    return finishBuiltinToolFailure(ctx, execution, `Failed to submit Long Horizon work: ${message}`);
  }
}

export async function handleSubmitReview(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(SUBMIT_REVIEW_TOOL_NAME, outputItem.arguments, submitReviewArgumentsSchema);
  if (!parsed.ok) {
    return toolErrorResult(parsed.error);
  }

  const execution = await startBuiltinToolExecution(ctx, state, outputItem, {
    inputLabel: "Review",
    inputText: summarizeToolEventValue(parsed.value) ?? parsed.value.review
  });

  if (!ctx.workflowActions?.submitLongHorizonReview) {
    return finishBuiltinToolFailure(ctx, execution, "submit_review is not available in this run.");
  }

  try {
    const result = await ctx.workflowActions.submitLongHorizonReview(parsed.value.review, parsed.value.approved);
    const finished = await finishBuiltinToolSuccess(ctx, execution, {
      ok: true,
      round_no: result.roundNo,
      approved_count: result.approvedCount,
      rejected_count: result.rejectedCount,
      total_count: result.totalCount,
      majority: result.majority,
      outcome: result.outcome
    });
    return { ...finished, workflowPause: { kind: "long_horizon_reviewed" } };
  } catch (error) {
    rethrowIfTaskCancelled(error);
    const message = error instanceof Error ? error.message : String(error);
    return finishBuiltinToolFailure(ctx, execution, `Failed to submit review: ${message}`);
  }
}
