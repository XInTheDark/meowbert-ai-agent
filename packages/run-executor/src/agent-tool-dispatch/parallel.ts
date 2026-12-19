import type { ResponseFunctionToolCall, ResponseOutputItem } from "openai/resources/responses/responses";
import { parseSkillToolName } from "../agent/mcp-client.js";
import { isCutOffFunctionCall } from "../agent/model-response-cut-off.js";
import { isFunctionCallItem } from "../agent/utils.js";
import {
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  LEGACY_SEARCH_TASK_HISTORY_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  RUN_SHELL_TOOL_NAME,
  SEARCH_DRIVE_FOLDER_TOOL_NAME,
  SEARCH_WEB_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  VIEW_FILE_NATIVE_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  VIEW_TASK_HISTORY_TOOL_NAME
} from "../agent-tools/index.js";
import { HOST_SHELL_TOOL } from "../agent-tools/host-shell.js";
import { READ_TASK_EVIDENCE_TOOL_NAME } from "../agent-tools/memory-evidence.js";
import { MEMORY_QUERY_TOOL_NAME } from "../agent-tools/memory-records.js";
import { SUBAGENT_TOOL_NAMES } from "../agent-tools/subagents.js";
import { LIST_LANES_TOOL_NAME, STEER_TOOL_NAME, STOP_LANE_TOOL_NAME } from "../agent-tools/swarm.js";
import { EXEC_TOOL_NAME } from "../code-mode/exec-tool.js";
import { MAX_PARALLEL_TOOL_CALLS } from "../code-mode/script-runtime.js";
import { SEARCH_TOOLS_TOOL_NAME } from "../code-mode/search-tools-tool.js";
import { isApplyPatchCallItem, isApplyPatchCustomToolCallItem } from "../agent/apply-patch.js";
import { isContextManagementV2Tool } from "./handlers/context-management-v2.js";
import { hasFunctionCallOutput } from "./state.js";
import type { ToolDispatchContext, ToolDispatchState } from "./types.js";

export const MAX_PARALLEL_TOP_LEVEL_TOOL_CALLS = MAX_PARALLEL_TOOL_CALLS;

const PARALLEL_SAFE_TOOL_NAMES = new Set<string>([
  EXEC_TOOL_NAME,
  HOST_SHELL_TOOL.name,
  SEARCH_WEB_TOOL_NAME,
  VIEW_FILE_NATIVE_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  MEMORY_QUERY_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  LEGACY_SEARCH_TASK_HISTORY_TOOL_NAME,
  VIEW_TASK_HISTORY_TOOL_NAME,
  READ_TASK_EVIDENCE_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  SEARCH_DRIVE_FOLDER_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  SEARCH_TOOLS_TOOL_NAME,
  LIST_LANES_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  STEER_TOOL_NAME,
  STOP_LANE_TOOL_NAME,
  ...SUBAGENT_TOOL_NAMES.filter((name) => name !== "wait_subagent")
]);

// Browser MCP skills share a single interactive browser session across calls in a turn.
const SERIAL_SKILL_IDS = new Set<string>(["browser_use", "host_browser"]);

function isParallelSafeRunShell(argumentsText: string): boolean {
  try {
    const parsed = JSON.parse(argumentsText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    if (Boolean(parsed.session_id) || Boolean(parsed.memory_write) || Boolean(parsed.background) || Boolean(parsed.background_id)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isParallelSafeFunctionCall(
  item: ResponseFunctionToolCall,
  ctx: Pick<ToolDispatchContext, "notesOnly" | "contextManagementV2">,
  state: Pick<ToolDispatchState, "conversationItems" | "runPersistedItems">
): boolean {
  if (ctx.notesOnly || isCutOffFunctionCall(item) || hasFunctionCallOutput(state as ToolDispatchState, item.call_id)) {
    return false;
  }
  if (ctx.contextManagementV2 && isContextManagementV2Tool(item.name)) {
    return false;
  }
  if (item.name === RUN_SHELL_TOOL_NAME) {
    return isParallelSafeRunShell(item.arguments);
  }
  if (PARALLEL_SAFE_TOOL_NAMES.has(item.name)) {
    return true;
  }
  const skillTool = parseSkillToolName(item.name);
  return skillTool !== null && !SERIAL_SKILL_IDS.has(skillTool.skillId.replace(/[^A-Za-z0-9_]/g, "_"));
}

function isDispatchableOutputItem(item: ResponseOutputItem): boolean {
  return isFunctionCallItem(item)
    || isApplyPatchCallItem(item)
    || isApplyPatchCustomToolCallItem(item)
    || item.type === "custom_tool_call"
    || item.type === "web_search_call";
}

export type DispatchBatch =
  | { kind: "parallel"; items: ResponseFunctionToolCall[] }
  | { kind: "serial"; item: ResponseOutputItem };

// Groups adjacent parallel-safe function calls into concurrent batches while ignoring non-tool items
// (such as interleaved reasoning or message blocks) so they never split a parallel turn.
export function partitionDispatchBatches(
  items: ResponseOutputItem[],
  ctx: Pick<ToolDispatchContext, "notesOnly" | "contextManagementV2">,
  state: Pick<ToolDispatchState, "conversationItems" | "runPersistedItems">
): DispatchBatch[] {
  const batches: DispatchBatch[] = [];
  let parallelRun: ResponseFunctionToolCall[] = [];
  const seenBatchCallIds = new Set<string>();

  const flushParallel = () => {
    if (parallelRun.length === 1) {
      batches.push({ kind: "serial", item: parallelRun[0]! });
    } else if (parallelRun.length > 1) {
      batches.push({ kind: "parallel", items: parallelRun });
    }
    parallelRun = [];
    seenBatchCallIds.clear();
  };

  for (const item of items) {
    if (!isDispatchableOutputItem(item)) continue;
    if (isFunctionCallItem(item) && isParallelSafeFunctionCall(item, ctx, state) && !seenBatchCallIds.has(item.call_id)) {
      parallelRun.push(item);
      seenBatchCallIds.add(item.call_id);
      continue;
    }
    flushParallel();
    batches.push({ kind: "serial", item });
  }
  flushParallel();
  return batches;
}

// Runs `worker` across `items` with bounded concurrency, preserving input order in the returned
// array. If any call rejects (e.g. TASK_CANCELLED), waits for in-flight calls to settle and rethrows
// the first error so no background work leaks after cancellation.
export async function runWithBoundedConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const concurrency = Math.max(1, Math.min(limit, items.length));
  let nextIndex = 0;
  let firstError: { hasError: boolean; error: unknown } = { hasError: false, error: undefined };

  const runner = async () => {
    while (true) {
      if (firstError.hasError) return;
      const index = nextIndex;
      if (index >= items.length) return;
      nextIndex += 1;
      try {
        results[index] = await worker(items[index]!, index);
      } catch (error) {
        if (!firstError.hasError) {
          firstError = { hasError: true, error };
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, runner));
  if (firstError.hasError) {
    throw firstError.error;
  }
  return results;
}
