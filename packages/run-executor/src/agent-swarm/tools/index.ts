import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import {
  BOARD_TOOL_NAME,
  CHECK_TOOL_NAME,
  DIVERGE_TOOL_NAME,
  LIST_LANES_TOOL_NAME,
  RESUME_TOOL_NAME,
  SHARE_TOOL_NAME,
  SPLIT_TOOL_NAME,
  STEER_TOOL_NAME,
  STOP_LANE_TOOL_NAME,
  SUBMIT_TOOL_NAME
} from "../../agent-tools/swarm.js";
import type { SwarmBackend } from "../backend.js";
import { toolErrorResult, type ToolCallResult } from "../../agent-tool-dispatch/tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../../agent-tool-dispatch/types.js";
import { handleBoard } from "./board.js";
import { handleCheck } from "./check.js";
import { handleDiverge } from "./diverge.js";
import { handleListLanes } from "./list-lanes.js";
import { handleResume } from "./resume.js";
import { handleShare } from "./share.js";
import { handleSplit } from "./split.js";
import { handleSteer } from "./steer.js";
import { handleStopLane } from "./stop.js";
import { handleSubmit } from "./submit.js";

export async function handleSwarmTool(backend: SwarmBackend, call: ResponseFunctionToolCall, ctx: ToolDispatchContext, state: ToolDispatchState): Promise<ToolCallResult> {
  switch (call.name) {
    case SPLIT_TOOL_NAME: return handleSplit(backend, call, ctx, state);
    case DIVERGE_TOOL_NAME: return handleDiverge(backend, call, ctx, state);
    case CHECK_TOOL_NAME: return handleCheck(backend, call, ctx, state);
    case STEER_TOOL_NAME: return handleSteer(backend, call, ctx);
    case STOP_LANE_TOOL_NAME: return handleStopLane(backend, call, ctx);
    case RESUME_TOOL_NAME: return handleResume(backend, call, ctx, state);
    case LIST_LANES_TOOL_NAME: return handleListLanes(backend, call, ctx);
    case SHARE_TOOL_NAME: return handleShare(backend, call, ctx);
    case SUBMIT_TOOL_NAME: return handleSubmit(backend, call, ctx, state);
    case BOARD_TOOL_NAME: return handleBoard(backend, call, ctx);
    default: return toolErrorResult(`Unknown swarm tool: ${call.name}`);
  }
}
