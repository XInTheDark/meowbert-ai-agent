import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { boardArgumentsSchema } from "../../agent-tools/swarm.js";
import type { ToolCallResult } from "../../agent-tool-dispatch/tool-call-result.js";
import type { ToolDispatchContext } from "../../agent-tool-dispatch/types.js";
import type { SwarmBackend } from "../backend.js";
import { listUnattendedBoardItems, type SwarmBoardItem } from "../board-types.js";
import { runSwarmToolCall, swarmRunRef } from "./swarm-tool-call.js";

function toOutputItem(item: SwarmBoardItem, callerTaskId: string) {
  return {
    item: item.item,
    title: item.title,
    status: item.status,
    owner: item.owner_id === null ? null : item.owner_id === callerTaskId ? "me" : item.owner_kind === "leader" ? "leader" : item.owner_id,
    owner_title: item.owner_kind === "lane" ? item.owner_title : null,
    owner_finished: item.owner_kind === "lane" && !item.owner_active,
    detail: item.detail,
    outputs: item.outputs,
    updated_at: item.updated_at
  };
}

export function buildBoardOutput(items: SwarmBoardItem[], callerTaskId: string) {
  if (items.length === 0) {
    return { items: [], message: "The board is empty. Add an item for each part of the work with board changes whose item is null." };
  }
  const unattended = listUnattendedBoardItems(items).map((item) => item.item);
  return {
    items: items.map((item) => toOutputItem(item, callerTaskId)),
    ...(unattended.length > 0 ? { unattended_items: unattended } : {})
  };
}

export async function handleBoard(backend: SwarmBackend, call: ResponseFunctionToolCall, ctx: ToolDispatchContext): Promise<ToolCallResult> {
  return runSwarmToolCall(call, ctx, boardArgumentsSchema, async (args) => {
    const run = swarmRunRef(ctx);
    const items = args.changes.length > 0 ? await backend.changeBoard(run, args.changes) : await backend.readBoard(run);
    return { output: buildBoardOutput(items, ctx.taskId) };
  });
}
