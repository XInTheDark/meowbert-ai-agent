import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { resolveAgentSwarmSpawnLimits } from "@meowbert/shared";
import { splitArgumentsSchema } from "../../agent-tools/swarm.js";
import { buildLaneModelRoute } from "../model-route.js";
import type { SwarmBackend } from "../backend.js";
import { buildLaneBrief } from "../prompt.js";
import { toolErrorResult, type ToolCallResult } from "../../agent-tool-dispatch/tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import type { SwarmBoardItem } from "../board-types.js";
import { SwarmToolError } from "../tool-error.js";
import { checkForkCallPosition, forkLanesFromCall, laneLabel, swarmSharedDirectory, type NewLane } from "./fork-call.js";
import { runSwarmToolCall, swarmRunRef } from "./swarm-tool-call.js";

// Board items named in the split, checked before any lane starts.
async function resolveBoardItems(backend: SwarmBackend, ctx: ToolDispatchContext, wanted: number[][]): Promise<string | SwarmBoardItem[]> {
  const all = wanted.flat();
  if (all.length === 0) return [];
  if (new Set(all).size !== all.length) return "Give each board item to one lane.";
  const board = await backend.readBoard(swarmRunRef(ctx));
  const missing = all.filter((number) => !board.some((item) => item.item === number));
  return missing.length > 0 ? `The board has no item ${missing.map((number) => `#${number}`).join(", ")}.` : board;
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
      modelRoute: buildLaneModelRoute(ctx.swarm!.run.router, lane.model, lane.effort)
    }));
    const itemsOf = (label: string) => board.filter((item) => wantedItems[lanes.findIndex((lane) => lane.label === label)]?.includes(item.item));
    const spinePath = args.spine_path;
    const sharedDir = swarmSharedDirectory(ctx);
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
      }),
      onCreated: (created) => assignBoardItems(backend, ctx, created.flatMap((lane) =>
        itemsOf(lane.label).map((item) => ({ item: item.item, owner: lane.taskId }))))
    });
  });
}

// The items were checked before the fork; if one changed since, the lanes still run and their briefs
// name the items, so a failed assignment is logged rather than failing the split.
async function assignBoardItems(backend: SwarmBackend, ctx: ToolDispatchContext, assignments: Array<{ item: number; owner: string }>): Promise<void> {
  if (assignments.length === 0) return;
  try {
    await backend.changeBoard(swarmRunRef(ctx), assignments.map(({ item, owner }) => ({
      item, owner, status: "doing", title: null, detail: null, outputs: null
    })));
  } catch (error) {
    if (!(error instanceof SwarmToolError)) throw error;
    console.warn("[agent-swarm] board assignment after split failed", error.message);
  }
}
