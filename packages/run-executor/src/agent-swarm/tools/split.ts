import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import { MemoryRecordError, normalizeMemoryRecordKey, resolveAgentSwarmSpawnLimits } from "@meowbert/shared";
import { splitArgumentsSchema } from "../../agent-tools/swarm.js";
import { buildLaneModelRoute } from "../model-route.js";
import type { SwarmBackend } from "../backend.js";
import { buildLaneBrief } from "../prompt.js";
import { toolErrorResult, type ToolCallResult } from "../../agent-tool-dispatch/tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import { checkForkCallPosition, forkLanesFromCall, isFreshOnlySwarmContext, laneLabel, swarmSharedDirectory, type NewLane } from "./fork-call.js";
import { runSwarmToolCall } from "./swarm-tool-call.js";

// Swarm record keys named in the split. Whether each is an active swarm record is checked when the
// lanes are created, in the same step that makes each lane their owner.
function resolveBoardKeys(ctx: ToolDispatchContext, wanted: string[][]): string | string[][] {
  if (wanted.flat().length === 0) return wanted;
  if (ctx.swarm!.run.withinDiverge) return "You are answering a diverge question alone, so your lanes do not take swarm records. Leave out board_keys.";
  let keys: string[][];
  try {
    keys = wanted.map((laneKeys) => laneKeys.map(normalizeMemoryRecordKey));
  } catch (error) {
    return error instanceof MemoryRecordError ? error.message : String(error);
  }
  const all = keys.flat();
  return new Set(all).size === all.length ? keys : "Give each swarm record to one lane.";
}

export async function handleSplit(backend: SwarmBackend, call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  return runSwarmToolCall(call, ctx, splitArgumentsSchema, async (args) => {
    const positionError = checkForkCallPosition(call, ctx, state);
    if (positionError) return toolErrorResult(positionError);
    const maxLanes = resolveAgentSwarmSpawnLimits(ctx.swarm!.run.settings).maxLanesPerParent;
    if (args.lanes.length > maxLanes) return toolErrorResult(`Split into at most ${maxLanes} lanes.`);
    const boardKeys = resolveBoardKeys(ctx, args.lanes.map((lane) => lane.board_keys ?? []));
    if (typeof boardKeys === "string") return toolErrorResult(boardKeys);

    const freshOnly = isFreshOnlySwarmContext(ctx);
    if (freshOnly && args.lanes.some((lane) => lane.context === "fork")) {
      return toolErrorResult("Forked lane context is disabled for this model. Omit context (or pass \"fresh\") and put everything each lane needs in direction, spine_path, board_keys, or files.");
    }

    const lanes: NewLane[] = args.lanes.map((lane, index) => ({
      label: laneLabel(index),
      title: lane.title,
      direction: lane.direction,
      weight: lane.weight ?? 1,
      context: freshOnly || lane.context === "fresh" ? "fresh" : "fork",
      modelRoute: buildLaneModelRoute(ctx.swarm!.run.router, lane.model, lane.effort),
      boardKeys: boardKeys[index]
    }));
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
        boardKeys: lane.boardKeys ?? [],
        fresh: lane.context === "fresh"
      })
    });
  });
}
