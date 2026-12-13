import type { FunctionTool } from "openai/resources/responses/responses";
import { parseSkillToolName, providerSafeSkillToolId } from "../agent/mcp-client.js";
import { isToolGroupTool, resolveToolPlacement } from "../agent-tools/index.js";

// Views over the tools exec can call, by where tool-placement.ts puts them: warm tools are documented
// in full in the system prompt, cold ones get a line there under their group.

export interface ToolCatalogGroup {
  id: string;
  tools: FunctionTool[];
}

export function isWarmTool(tool: FunctionTool): boolean {
  return resolveToolPlacement(tool.name).tier === "warm";
}

// Skill tools and on-demand built-in groups arrive through enable_skill, whose prompt update
// describes them. Leaving them out of the catalog in the system prompt keeps the cached prompt
// prefix the same when one loads mid-task.
export function isLoadedOnDemand(tool: FunctionTool): boolean {
  return parseSkillToolName(tool.name) !== null || isToolGroupTool(tool.name);
}

export function toolGroupId(tool: FunctionTool): string | null {
  const placement = resolveToolPlacement(tool.name);
  return placement.tier === "cold" ? placement.group : null;
}

// Matches a group however it is spelled: a skill's tools carry "google_workspace", its id is
// "google-workspace".
export function normalizeGroupId(group: string): string {
  return providerSafeSkillToolId(group.trim());
}

// Groups the cold tools, keeping the order they were offered in.
export function groupColdTools(tools: FunctionTool[]): ToolCatalogGroup[] {
  const groups = new Map<string, FunctionTool[]>();
  for (const tool of tools) {
    const id = toolGroupId(tool);
    if (id === null) continue;
    groups.set(id, [...(groups.get(id) ?? []), tool]);
  }
  return [...groups].map(([id, members]) => ({ id, tools: members }));
}
