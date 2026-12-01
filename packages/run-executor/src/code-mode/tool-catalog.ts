import type { FunctionTool } from "openai/resources/responses/responses";
import { parseSkillToolName, providerSafeSkillToolId } from "../agent/mcp-client.js";
import {
  CONTEXT_REPLACE_CALLS_TOOL_NAME,
  CREATE_PROJECT_CANVAS_TOOL_NAME,
  HISTORY_READ_ITEM_TOOL_NAME,
  HISTORY_SEARCH_TOOL_NAME,
  HOST_SHELL_TOOL_NAME,
  LIVE_SYNC_FILE_VERSIONS_TOOL_NAME,
  NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
  NOTES_READ_FILE_TOOL_NAME,
  NOTES_SEARCH_CONTENTS_TOOL_NAME,
  SHOW_CANVAS_TOOL_NAME,
  EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME,
  HARNESS_SETTINGS_TOOL_NAME,
  GET_LIVE_SYNC_STATUS_TOOL_NAME,
  LIST_LIVE_SYNC_FILES_TOOL_NAME,
  MARK_ARTIFACT_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  INDEX_SAVE_TOOL_NAME,
  PULL_LIVE_SYNC_FILE_TOOL_NAME,
  PUSH_LIVE_SYNC_FILE_TOOL_NAME,
  SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME,
  QUERY_TASKS_TOOL_NAME,
  REFRESH_GH_TOKEN_TOOL_NAME,
  RUN_SHELL_TOOL_NAME,
  SCHEDULE_TASK_TOOL_NAME,
  SEARCH_WEB_TOOL_NAME,
  SHELL_SESSION_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  VIEW_TASK_HISTORY_TOOL_NAME,
  isToolGroupTool
} from "../agent-tools/index.js";
import { READ_TASK_EVIDENCE_TOOL_NAME } from "../agent-tools/memory-evidence.js";
import { MEMORY_QUERY_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_SET_TOOL_NAME } from "../agent-tools/memory-records.js";
import { PROJECT_MAP_TOOL_NAMES } from "../agent-tools/project-map.js";
import { PROJECT_MASTER_TOOL_NAMES } from "../agent-tools/project-master.js";
import { SUBAGENT_TOOL_NAMES } from "../agent-tools/subagents.js";
import { LIST_LANES_TOOL_NAME } from "../agent-tools/swarm.js";

// How exec presents the tools it can call. Warm tools, which most tasks reach for, are documented in
// full in the system prompt. Every other tool is cold and documented on demand by search_tools,
// grouped by feature for built-ins and by skill for skill tools. Cold tools that are always there are
// also listed by name in exec's description; tools loaded mid-task are announced by enable_skill.

const WARM_TOOL_NAMES = new Set<string>([
  RUN_SHELL_TOOL_NAME,
  HOST_SHELL_TOOL_NAME,
  SHELL_SESSION_TOOL_NAME,
  SEARCH_WEB_TOOL_NAME,
  MEMORY_SEARCH_TOOL_NAME,
  MEMORY_SET_TOOL_NAME,
  MEMORY_RETIRE_TOOL_NAME,
  MEMORY_QUERY_TOOL_NAME,
  INDEX_LOOKUP_TOOL_NAME,
  INDEX_SAVE_TOOL_NAME,
  MARK_ARTIFACT_TOOL_NAME,
  VIEW_IMAGE_TOOL_NAME,
  VIEW_PDF_FILE_TOOL_NAME,
  LIST_LANES_TOOL_NAME
]);

const BUILT_IN_GROUPS: Record<string, readonly string[]> = {
  subagents: SUBAGENT_TOOL_NAMES,
  task_history: [QUERY_TASKS_TOOL_NAME, VIEW_TASK_HISTORY_TOOL_NAME, READ_TASK_EVIDENCE_TOOL_NAME],
  live_sync: [
    LIST_LIVE_SYNC_FILES_TOOL_NAME,
    GET_LIVE_SYNC_STATUS_TOOL_NAME,
    PULL_LIVE_SYNC_FILE_TOOL_NAME,
    PUSH_LIVE_SYNC_FILE_TOOL_NAME,
    SEARCH_LIVE_SYNC_FOLDER_TOOL_NAME,
    LIVE_SYNC_FILE_VERSIONS_TOOL_NAME
  ],
  scheduling: [SCHEDULE_TASK_TOOL_NAME, EDIT_CURRENT_TASK_SCHEDULE_TOOL_NAME, HARNESS_SETTINGS_TOOL_NAME],
  canvas: [SHOW_CANVAS_TOOL_NAME, CREATE_PROJECT_CANVAS_TOOL_NAME],
  github: [REFRESH_GH_TOKEN_TOOL_NAME],
  project_master: PROJECT_MASTER_TOOL_NAMES,
  project_map: PROJECT_MAP_TOOL_NAMES,
  context: [
    CONTEXT_REPLACE_CALLS_TOOL_NAME,
    HISTORY_SEARCH_TOOL_NAME,
    HISTORY_READ_ITEM_TOOL_NAME,
    NOTES_LIST_FILES_BY_PREFIX_TOOL_NAME,
    NOTES_READ_FILE_TOOL_NAME,
    NOTES_SEARCH_CONTENTS_TOOL_NAME
  ]
};

const BUILT_IN_GROUP_BY_TOOL = new Map(
  Object.entries(BUILT_IN_GROUPS).flatMap(([group, names]) => names.map((name) => [name, group] as const))
);

export const OTHER_GROUP = "other";

export interface ToolCatalogGroup {
  id: string;
  tools: FunctionTool[];
}

export function isWarmTool(tool: FunctionTool): boolean {
  return WARM_TOOL_NAMES.has(tool.name);
}

// Skill tools and on-demand built-in groups arrive through enable_skill, whose prompt update names
// them. Leaving them out of exec's description keeps the tool list, and so the cached prompt
// prefix, the same when one loads mid-task.
export function isLoadedOnDemand(tool: FunctionTool): boolean {
  return parseSkillToolName(tool.name) !== null || isToolGroupTool(tool.name);
}

export function toolGroupId(tool: FunctionTool): string {
  return parseSkillToolName(tool.name)?.skillId ?? BUILT_IN_GROUP_BY_TOOL.get(tool.name) ?? OTHER_GROUP;
}

// Accepts a group as exec lists it or by its skill id ("google-workspace" for "google_workspace").
export function normalizeGroupId(group: string): string {
  return providerSafeSkillToolId(group.trim());
}

// Groups the cold tools, keeping the order they were offered in.
export function groupColdTools(tools: FunctionTool[]): ToolCatalogGroup[] {
  const groups = new Map<string, FunctionTool[]>();
  for (const tool of tools) {
    if (isWarmTool(tool)) continue;
    const id = toolGroupId(tool);
    groups.set(id, [...(groups.get(id) ?? []), tool]);
  }
  return [...groups].map(([id, members]) => ({ id, tools: members }));
}
