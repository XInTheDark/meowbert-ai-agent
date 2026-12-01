import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import type { MemoryRecord } from "@meowbert/shared";
import {
  MEMORY_QUERY_DEFAULT_LIMIT,
  MEMORY_QUERY_TOOL_NAME,
  MEMORY_RETIRE_TOOL_NAME,
  MEMORY_SET_TOOL_NAME,
  memoryQueryArgumentsSchema,
  memoryRetireArgumentsSchema,
  memorySetArgumentsSchema
} from "../../agent-tools/memory-records.js";
import { parseToolArguments } from "../../agent/utils.js";
import { finishBuiltinToolFailure, finishBuiltinToolSuccess, startBuiltinToolExecution } from "../events.js";
import { toolErrorResult, type ToolCallResult } from "../tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { getErrorMessage, rethrowIfTaskCancelled } from "../utils.js";

// What the agent sees of a record: the point and where it came from, without internal ids.
export function recordView(record: MemoryRecord): Record<string, unknown> {
  return {
    key: record.key,
    scope: record.scope,
    type: record.type,
    value: record.value,
    pinned: record.pinned,
    source: record.source,
    ...(record.sourceDetail ? { source_detail: record.sourceDetail } : {}),
    ...(record.link ? { link: record.link } : {}),
    ...(record.status === "active" ? {} : { status: record.status }),
    ...(record.retiredReason ? { retired_reason: record.retiredReason } : {}),
    version: record.version,
    updated_at: record.updatedAt
  };
}

function unavailable(ctx: ToolDispatchContext, write: boolean): string | null {
  if (!ctx.memoryEnabled) return "Memory is disabled for this run.";
  if (write && ctx.readOnly) return "This task is read-only, so it cannot change Memory records.";
  return null;
}

async function runRecordTool(
  call: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState,
  input: { label: string; text: string; write: boolean; failure: string; run: () => Promise<unknown> }
): Promise<ToolCallResult> {
  const refused = unavailable(ctx, input.write);
  if (refused) return toolErrorResult(refused);
  const execution = await startBuiltinToolExecution(ctx, state, call, { inputLabel: input.label, inputText: input.text });
  try {
    return await finishBuiltinToolSuccess(ctx, execution, await input.run());
  } catch (error) {
    rethrowIfTaskCancelled(error);
    return finishBuiltinToolFailure(ctx, execution, `${input.failure}: ${getErrorMessage(error)}`);
  }
}

export async function handleMemorySet(call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(MEMORY_SET_TOOL_NAME, call.arguments, memorySetArgumentsSchema);
  if (!parsed.ok) return toolErrorResult(parsed.error);
  const args = parsed.value;
  return runRecordTool(call, ctx, state, {
    label: "Record",
    text: `${args.scope}/${args.key}`,
    write: true,
    failure: "Could not save the record",
    run: async () => {
      const result = await ctx.control.platform.setMemoryRecord({
        key: args.key,
        scope: args.scope,
        type: args.type,
        value: args.value,
        pinned: args.pinned,
        source: args.source,
        sourceDetail: args.source_detail,
        link: args.link
      });
      return { change: result.change, record: recordView(result.record) };
    }
  });
}

export async function handleMemoryRetire(call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(MEMORY_RETIRE_TOOL_NAME, call.arguments, memoryRetireArgumentsSchema);
  if (!parsed.ok) return toolErrorResult(parsed.error);
  const args = parsed.value;
  return runRecordTool(call, ctx, state, {
    label: "Record",
    text: `${args.scope}/${args.key}`,
    write: true,
    failure: "Could not retire the record",
    run: async () => ({ retired: recordView(await ctx.control.platform.retireMemoryRecord(args)) })
  });
}

export async function handleMemoryQuery(call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(MEMORY_QUERY_TOOL_NAME, call.arguments, memoryQueryArgumentsSchema);
  if (!parsed.ok) return toolErrorResult(parsed.error);
  const args = parsed.value;
  const query = args.query?.trim() || null;
  return runRecordTool(call, ctx, state, {
    label: query ? "Query" : "Filters",
    text: query ?? [args.scope ?? "all", ...(args.types ?? []), ...(args.keys ?? [])].join(", "),
    write: false,
    failure: "Could not query records",
    run: async () => {
      const output = await ctx.control.platform.queryMemoryRecords({
        query,
        scope: args.scope ?? "all",
        types: args.types,
        keys: args.keys,
        includeInactive: args.include_inactive === true,
        limit: args.limit ?? MEMORY_QUERY_DEFAULT_LIMIT
      });
      return { match: output.match, count: output.records.length, records: output.records.map(recordView) };
    }
  });
}
