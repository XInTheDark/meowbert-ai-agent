import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { resolveAgentSwarmSpawnLimits } from "@meowbert/shared";
import { splitArgumentsSchema } from "../../agent-tools/swarm.js";
import { buildLaneModelRoute } from "../model-route.js";
import type { SwarmBackend } from "../backend.js";
import { buildLaneBrief } from "../prompt.js";
import { toolErrorResult, type ToolCallResult } from "../../agent-tool-dispatch/tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import { OPEN_BOARD_ITEM_STATUSES, type SwarmBoardItem } from "../board-types.js";
import { checkForkCallPosition, forkLanesFromCall, laneLabel, swarmSharedDirectory, type NewLane } from "./fork-call.js";
import { runSwarmToolCall, swarmRunRef } from "./swarm-tool-call.js";

// Board items named in the split, checked before any lane starts. An item a lane is given must still
// be open and not held by another lane that is running.
async function resolveBoardItems(backend: SwarmBackend, ctx: ToolDispatchContext, wanted: number[][]): Promise<string | SwarmBoardItem[]> {
  const all = wanted.flat();
  if (all.length === 0) return [];
  if (ctx.swarm!.run.withinDiverge) return "You are answering a diverge question alone, so you do not use the board. Leave out board_items.";
  if (new Set(all).size !== all.length) return "Give each board item to one lane.";
  const board = await backend.readBoard(swarmRunRef(ctx));
  const named = all.map((number) => ({ number, item: board.find((item) => item.item === number) }));
  const missing = named.filter(({ item }) => !item).map(({ number }) => `#${number}`);
  if (missing.length > 0) return `The board has no item ${missing.join(", ")}.`;
  const closed = named.filter(({ item }) => !OPEN_BOARD_ITEM_STATUSES.includes(item!.status)).map(({ number }) => `#${number}`);
  if (closed.length > 0) return `Item ${closed.join(", ")} is already done or dropped; reopen it with board first if it needs more work.`;
  const held = named.filter(({ item }) => item!.owner_kind === "lane" && item!.owner_active && item!.owner_id !== ctx.taskId)
    .map(({ number, item }) => `#${number} (${item!.owner_title ?? item!.owner_id})`);
  return held.length > 0 ? `Item ${held.join(", ")} belongs to a lane that is still running.` : board;
}

export async function handleSplit(backend: SwarmBackend, call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  return runSwarmToolCall(call, ctx, splitArgumentsSchema, async (args) => {
    const positionError = checkForkCallPosition(call, ctx, state);
    if (positionError) return toolErrorResult(positionError);
    const maxLanes = resolveAgentSwarmSpawnLimits(ctx.swarm!.run.settings).maxLanesPerParent;
    if (args.lanes.length > maxLanes) return toolErrorResult(`Split into at most ${maxLanes} lanes.`);
    const wantedItems = args.lanes.map((lane) => lane.board_items ?? []);
    const board = await resolveBoardItems(backend, ctx, wantedItems);
    if (typeof board === "string") return toolErrorResult(board);

    const lanes: NewLane[] = args.lanes.map((lane, index) => ({
      label: laneLabel(index),
      title: lane.title,
      direction: lane.direction,
      weight: lane.weight ?? 1,
      modelRoute: buildLaneModelRoute(ctx.swarm!.run.router, lane.model, lane.effort),
      boardItems: wantedItems[index]
    }));
    const itemsOf = (label: string) => board.filter((item) => wantedItems[lanes.findIndex((lane) => lane.label === label)]?.includes(item.item));
    const spinePath = args.spine_path;
    // Lanes inside a diverge branch keep to their own folders, like the branch itself.
    const sharedDir = ctx.swarm!.run.withinDiverge ? null : swarmSharedDirectory(ctx);
    return forkLanesFromCall(backend, {
      call,
      ctx,
      state,
      kind: "split",
      lanes,
      spinePath,
      wait: args.wait !== false,
      buildBrief: (lane) => buildLaneBrief({
        label: lane.label,
        title: lane.title,
        direction: lane.direction,
        laneDir: lane.laneDir,
        sharedDir,
        spinePath,
        siblingTitles: lanes.filter((other) => other.label !== lane.label).map((other) => `${other.label} ${other.title}`),
        boardItems: itemsOf(lane.label)
      })
    });
  });
}
