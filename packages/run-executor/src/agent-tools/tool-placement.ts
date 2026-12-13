import { parseSkillToolName } from "../agent/mcp-client.js";
import { COMPUTER_RESPONSE_FUNCTION_TOOLS } from "../computer/computer-tools.js";
import { ORGANIZATION_TOOL_NAMES } from "./conversation-organization.js";
import { READ_TASK_EVIDENCE_TOOL_NAME } from "./memory-evidence.js";
import { MEMORY_RECORD_TOOL_NAMES } from "./memory-records.js";
import { UPDATE_PROGRESS_TOOL_NAME } from "./progress.js";
import { PROJECT_MAP_TOOL_NAMES } from "./project-map.js";
import { PROJECT_MASTER_TOOL_NAMES } from "./project-master.js";
import { SUBAGENT_TOOL_NAMES } from "./subagents.js";
import { LIST_LANES_TOOL_NAME, SWARM_TOOL_NAMES } from "./swarm.js";
import { toolGroupIdOf } from "./tool-groups.js";
import {
  APPLY_PATCH_TOOL_NAME,
  CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME,
  CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME,
  CONTEXT_REPLACE_CALLS_TOOL_NAME,
  CREATE_PROJECT_CANVAS_TOOL_NAME,
  CREATE_SUBTASK_TOOL_NAME,
  ENABLE_SKILL_TOOL_NAME,
  FINAL_RESPONSE_TOOL_NAME,
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  HISTORY_READ_ITEM_TOOL_NAME,
  HISTORY_SEARCH_TOOL_NAME,
  HOST_SHELL_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  INDEX_SAVE_TOOL_NAME,
  INIT_SANDBOX_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  MARK_ARTIFACT_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  NEW_CONTEXT_TOOL_NAME,
  NOTES_APPEND_TO_FILE_TOOL_NAME,
  NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
  NOTES_READ_FILE_TOOL_NAME,
  NOTES_SEARCH_CONTENTS_TOOL_NAME,
  NOTES_WRITE_FILE_TOOL_NAME,
  PULL_LIVE_SYNC_FILE_TOOL_NAME,
  PUSH_LIVE_SYNC_FILE_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  REFRESH_GH_TOKEN_TOOL_NAME,
  RUN_SHELL_TOOL_NAME,
  SEARCH_DRIVE_FOLDER_TOOL_NAME,
  SEARCH_WEB_TOOL_NAME,
  SEND_MESSAGE_TOOL_NAME,
  SHELL_SESSION_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  START_SUBTASK_TOOL_NAME,
  STOP_TASK_TOOL_NAME,
  SUBMIT_RESPONSE_TOOL_NAME,
  SUBMIT_REVIEW_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  VIEW_TASK_HISTORY_TOOL_NAME,
  WAIT_TOOL_NAME
} from "./shared.js";

// Where a tool sits when code mode is on, and so how the model learns about it:
// - direct: called by name, with its full definition in the request.
// - warm: called inside exec, with its full signature in the system prompt.
// - cold: called inside exec, with one line in the system prompt under its group; search_tools
//   returns its arguments.
// This table is the only place a built-in tool is placed. A skill's tools are cold under the skill,
// and so are the tools of a group that enable_skill loads (tool-groups.ts).
export type ToolPlacement = { tier: "direct" } | { tier: "warm" } | { tier: "cold"; group: string };

const DIRECT: ToolPlacement = { tier: "direct" };
const WARM: ToolPlacement = { tier: "warm" };

function place(placement: ToolPlacement, names: readonly string[]): Array<[string, ToolPlacement]> {
  return names.map((name) => [name, placement]);
}

function cold(group: string, names: readonly string[]): Array<[string, ToolPlacement]> {
  return place({ tier: "cold", group }, names);
}

const PLACEMENT_ENTRIES: Array<[string, ToolPlacement]> = [
  // Direct: tools that end or pause the turn, change the tool set or the context window, or drive the
  // computer. Progress updates ride beside exec in the same turn, a patch body is awkward to embed in
  // a JavaScript string, and notes must work while a context window is being checkpointed.
  ...place(DIRECT, [
    FINAL_RESPONSE_TOOL_NAME,
    SEND_MESSAGE_TOOL_NAME,
    WAIT_TOOL_NAME,
    STOP_TASK_TOOL_NAME,
    SUBMIT_RESPONSE_TOOL_NAME,
    SUBMIT_REVIEW_TOOL_NAME,
    UPDATE_PROGRESS_TOOL_NAME,
    ENABLE_SKILL_TOOL_NAME,
    INIT_SANDBOX_TOOL_NAME,
    APPLY_PATCH_TOOL_NAME,
    CONTEXT_CHECKPOINT_AND_COMPACT_TOOL_NAME,
    CONTEXT_CHECKPOINT_AND_TRIM_TOOL_NAME,
    NEW_CONTEXT_TOOL_NAME,
    NOTES_APPEND_TO_FILE_TOOL_NAME,
    NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
    NOTES_READ_FILE_TOOL_NAME,
    NOTES_SEARCH_CONTENTS_TOOL_NAME,
    NOTES_WRITE_FILE_TOOL_NAME,
    ...COMPUTER_RESPONSE_FUNCTION_TOOLS.map((tool) => tool.name),
    ...ORGANIZATION_TOOL_NAMES,
    ...SWARM_TOOL_NAMES.filter((name) => name !== LIST_LANES_TOOL_NAME)
  ]),
  // Warm: what most tasks reach for. list_lanes can return hundreds of lanes, so it runs inside exec
  // where a script can filter them.
  ...place(WARM, [
    RUN_SHELL_TOOL_NAME,
    HOST_SHELL_TOOL_NAME,
    SHELL_SESSION_TOOL_NAME,
    SEARCH_WEB_TOOL_NAME,
    MEMORY_SEARCH_TOOL_NAME,
    ...MEMORY_RECORD_TOOL_NAMES,
    INDEX_LOOKUP_TOOL_NAME,
    INDEX_SAVE_TOOL_NAME,
    MARK_ARTIFACT_TOOL_NAME,
    VIEW_IMAGE_TOOL_NAME,
    VIEW_PDF_FILE_TOOL_NAME,
    LIST_LANES_TOOL_NAME
  ]),
  // The two subtask tools are no longer offered; their handlers remain for old conversations.
  ...cold("subagents", [...SUBAGENT_TOOL_NAMES, CREATE_SUBTASK_TOOL_NAME, START_SUBTASK_TOOL_NAME]),
  ...cold("task_history", [QUERY_TASKS_TOOL_NAME, VIEW_TASK_HISTORY_TOOL_NAME, READ_TASK_EVIDENCE_TOOL_NAME]),
  ...cold("live_sync", [
    LIST_LIVE_SYNC_FILES_TOOL_NAME,
    GET_LIVE_SYNC_STATUS_TOOL_NAME,
    PULL_LIVE_SYNC_FILE_TOOL_NAME,
    PUSH_LIVE_SYNC_FILE_TOOL_NAME,
    SEARCH_DRIVE_FOLDER_TOOL_NAME,
    LIVE_SYNC_FILE_VERSIONS_TOOL_NAME
  ]),
  ...cold("canvas", [SHOW_CANVAS_TOOL_NAME, CREATE_PROJECT_CANVAS_TOOL_NAME]),
  ...cold("github", [REFRESH_GH_TOKEN_TOOL_NAME]),
  ...cold("project_master", PROJECT_MASTER_TOOL_NAMES),
  ...cold("project_map", PROJECT_MAP_TOOL_NAMES),
  // A script reads earlier outputs and replaces them without the model writing them out.
  ...cold("context", [CONTEXT_REPLACE_CALLS_TOOL_NAME, HISTORY_SEARCH_TOOL_NAME, HISTORY_READ_ITEM_TOOL_NAME])
];

function buildPlacementTable(entries: Array<[string, ToolPlacement]>): Map<string, ToolPlacement> {
  const table = new Map<string, ToolPlacement>();
  for (const [name, placement] of entries) {
    if (table.has(name)) throw new Error(`Tool "${name}" is placed twice.`);
    table.set(name, placement);
  }
  return table;
}

const PLACEMENT_BY_TOOL_NAME = buildPlacementTable(PLACEMENT_ENTRIES);

export function isPlacedBuiltInTool(toolName: string): boolean {
  return PLACEMENT_BY_TOOL_NAME.has(toolName) || toolGroupIdOf(toolName) !== null;
}

// A built-in tool missing from the table stays direct: it keeps its full definition, so the model can
// always call it. The placement test fails until it is added.
export function resolveToolPlacement(toolName: string): ToolPlacement {
  const loadedGroup = toolGroupIdOf(toolName) ?? parseSkillToolName(toolName)?.skillId;
  if (loadedGroup) return { tier: "cold", group: loadedGroup };
  return PLACEMENT_BY_TOOL_NAME.get(toolName) ?? DIRECT;
}
