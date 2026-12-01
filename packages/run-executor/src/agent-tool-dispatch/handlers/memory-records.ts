import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import type { MemoryRecord, MemoryRecordScope } from "@meowbert/shared";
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
    value: record.value,
    pinned: record.pinned,
    source: record.source,
    ...(record.link ? { link: record.link } : {}),
    ...(record.ownerTaskId ? { owner: record.ownerTaskId } : {}),
    ...(record.status === "active" ? {} : { status: record.status }),
    ...(record.retiredReason ? { retired_reason: record.retiredReason } : {}),
    version: record.version,
    updated_at: record.updatedAt
  };
}

// With workspace Memory off, an Agent Swarm still has its swarm records (the control plane refuses the
// other scopes). Check lanes and diverge answers work alone, so they read the swarm's records but
// don't change them.
function unavailable(ctx: ToolDispatchContext, write: boolean, scope: MemoryRecordScope | null): string | null {
  if (!ctx.memoryEnabled && !ctx.swarm) return "Memory is disabled for this run.";
  if (write && ctx.readOnly) return "This task is read-only, so it cannot change Memory records.";
  const lane = ctx.swarm?.run.lane;
  if (write && scope === "swarm" && (lane?.kind === "check" || ctx.swarm?.run.withinDiverge)) {
    return "You are working alone on a check or a diverge question, so you can read the swarm's records but not change them.";
  }
  return null;
}

async function runRecordTool(
  call: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState,
  input: { label: string; text: string; write: boolean; scope: MemoryRecordScope | null; failure: string; run: () => Promise<unknown> }
): Promise<ToolCallResult> {
  const refused = unavailable(ctx, input.write, input.scope);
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
    scope: args.scope,
    failure: "Could not save the record",
    run: async () => {
      const result = await ctx.control.platform.setMemoryRecord({
        key: args.key,
        scope: args.scope,
        value: args.value,
        pinned: args.pinned,
        source: args.source,
        link: args.link,
        owner: args.owner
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
    scope: args.scope,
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
    text: query ?? [args.scope ?? "all", ...(args.keys ?? [])].join(", "),
    write: false,
    scope: null,
    failure: "Could not query records",
    run: async () => {
      const output = await ctx.control.platform.queryMemoryRecords({
        query,
        scope: args.scope ?? "all",
        keys: args.keys,
        includeInactive: args.include_inactive === true,
        limit: args.limit ?? MEMORY_QUERY_DEFAULT_LIMIT
      });
      return { match: output.match, count: output.records.length, records: output.records.map(recordView) };
    }
  });
}
