import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import {
  applyTaskProgressUpdate,
  isEmptyTaskProgressUpdate,
  type TaskProgress,
  type TaskProgressStepPatch
} from "@meowbert/shared";
import { UPDATE_PROGRESS_TOOL_NAME, updateProgressArgumentsSchema } from "../../agent-tools/progress.js";
import { parseToolArguments } from "../../agent/utils.js";
import { finishBuiltinToolSuccess, startBuiltinToolExecution } from "../events.js";
import { toolErrorResult, type ToolCallResult } from "../tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";

function toStepPatch(step: {
  id: string | null;
  title: string;
  status: "done" | "active" | "pending" | "note";
  note: string | null;
  parent_id: string | null;
  refs: string[] | null;
}): TaskProgressStepPatch {
  return {
    id: step.id,
    title: step.title,
    status: step.status,
    note: step.note,
    parentId: step.parent_id,
    refs: step.refs
  };
}

function describeProgress(progress: TaskProgress): string {
  const steps = progress.steps.map((step) => {
    const prefix = step.parentId ? "  " : "";
    const refs = step.refs.length > 0 ? `\n${prefix}  Refs: ${step.refs.join(", ")}` : "";
    const note = step.note ? `\n${prefix}  ${step.note.replace(/\n/g, `\n${prefix}  `)}` : "";
    return `${prefix}[${step.status}] ${step.title}${note}${refs}`;
  });
  return [progress.goal, progress.status, ...steps].filter(Boolean).join("\n\n");
}

// The task keeps one living Map across runs. An update merges into it and the merged Map rides on
// the tool message, where the live chat anchor and Map sidebar read it. All-null reads it back.
export async function handleUpdateProgress(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  const parsed = parseToolArguments(UPDATE_PROGRESS_TOOL_NAME, outputItem.arguments, updateProgressArgumentsSchema);
  if (!parsed.ok) {
    return toolErrorResult(parsed.error);
  }
  const update = {
    goal: parsed.value.goal,
    status: parsed.value.status,
    steps: parsed.value.steps?.map(toStepPatch) ?? null,
    upsertSteps: parsed.value.upsert_steps?.map(toStepPatch) ?? null,
    removeStepIds: parsed.value.remove_step_ids ?? null,
    reset: parsed.value.reset ?? null
  };
  const current = await ctx.control.loadTaskProgress();
  if (isEmptyTaskProgressUpdate(update)) {
    const execution = await startBuiltinToolExecution(ctx, state, outputItem, { inputLabel: "Map", inputText: "View task map" });
    return finishBuiltinToolSuccess(ctx, execution, { progress: current ?? "No map yet." });
  }

  const progress = applyTaskProgressUpdate(current, update, { turnMessageId: ctx.getCurrentLeafMessageId() });
  if (!progress) {
    return toolErrorResult("Give a goal, a status, or at least one node.");
  }
  await ctx.control.saveTaskProgress(progress);
  const execution = await startBuiltinToolExecution(ctx, state, outputItem, {
    inputLabel: "Map",
    inputText: describeProgress(progress)
  });
  return finishBuiltinToolSuccess(ctx, execution, { ok: true, ids: progress.steps.map((step) => step.id) }, { messagePayload: { progress } });
}
