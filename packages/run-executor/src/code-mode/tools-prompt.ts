import type { FunctionTool } from "openai/resources/responses/responses";
import { ENABLE_SKILL_TOOL_NAME } from "../agent-tools/index.js";
import { EXEC_TOOL_NAME } from "./exec-tool.js";
import { SEARCH_TOOLS_TOOL_NAME } from "./search-tools-tool.js";
import { groupColdTools, isLoadedOnDemand, isWarmTool, type ToolCatalogGroup } from "./tool-catalog.js";
import { renderToolSignature, summarizeTool } from "./tool-signatures.js";

// The tools section of the system prompt. It lists every tool the model cannot see in its tool
// definitions: warm tools in full, cold tools with a line each, and skills that are not loaded.
// The two parts are separate prompt deltas, so a change in which cold tools a run offers repeats
// only the short catalog at the end of the conversation, not the warm signatures.
export const WARM_TOOLS_PROMPT_REASON = "code-mode-tools";
export const TOOL_CATALOG_PROMPT_REASON = "tool-catalog";
export const TOOLS_PROMPT_REASONS: readonly string[] = [WARM_TOOLS_PROMPT_REASON, TOOL_CATALOG_PROMPT_REASON];

// A skill or built-in tool group that enable_skill can load.
export interface LoadableCapability {
  id: string;
  name?: string;
  description: string;
  // Set for a skill the prompt only names, under this heading, leaving its description to search_tools.
  listedUnder?: string;
}

export interface ToolsPromptDelta {
  reason: string;
  content: string;
}

function buildWarmToolsPrompt(nestedTools: FunctionTool[]): string {
  const warmTools = nestedTools.filter(isWarmTool);
  if (warmTools.length === 0) return "";
  return [
    `Inside ${EXEC_TOOL_NAME}, pass large or quote-heavy text via \`inputs\` (read as \`inputs.<name>\`) and pipe it with \`tools.run_shell({ command: 'cat > "$TASK_DIR/file"', stdin: inputs.name })\` instead of embedding it in JS template literals or heredocs. If a large script fails and is saved under \`$TASK_SCRATCH_DIR/failed-exec/\`, patch it in place and re-run it with \`script_path\`.`,
    `Inside ${EXEC_TOOL_NAME}, these tools are async functions on \`tools\`:`,
    ...warmTools.map(renderToolSignature)
  ].join("\n\n");
}

export function renderToolSummaryLine(tool: FunctionTool): string {
  const summary = summarizeTool(tool);
  return summary ? `- ${tool.name}: ${summary}` : `- ${tool.name}`;
}

function renderColdGroup(group: ToolCatalogGroup): string {
  return [`${group.id}:`, ...group.tools.map(renderToolSummaryLine)].join("\n");
}

function buildColdToolsSection(nestedTools: FunctionTool[]): string | null {
  const groups = groupColdTools(nestedTools.filter((tool) => !isLoadedOnDemand(tool)));
  if (groups.length === 0) return null;
  return [
    `More tools inside ${EXEC_TOOL_NAME}, by group. Get a tool's arguments from ${SEARCH_TOOLS_TOOL_NAME} before you first call it.`,
    ...groups.map(renderColdGroup)
  ].join("\n\n");
}

function renderNamedOnly(capabilities: LoadableCapability[]): string[] {
  const byHeading = new Map<string, string[]>();
  for (const capability of capabilities) {
    const heading = capability.listedUnder!;
    byHeading.set(heading, [...(byHeading.get(heading) ?? []), `\`${capability.id}\``]);
  }
  return [...byHeading].map(([heading, ids]) => `- ${heading}: ${ids.join(", ")}`);
}

// Without search_tools there is nowhere to read a description, so every entry is described.
function buildLoadableSection(loadable: LoadableCapability[], canSearch: boolean): string | null {
  if (loadable.length === 0) return null;
  const namedOnly = canSearch ? loadable.filter((capability) => capability.listedUnder !== undefined) : [];
  const described = loadable.filter((capability) => !namedOnly.includes(capability));
  return [
    `Not loaded yet. Call \`${ENABLE_SKILL_TOOL_NAME}\` with the ID before you need one, and its tools are then described to you:`,
    ...described.map((capability) => `- \`${capability.id}\`: ${capability.description}`),
    ...(namedOnly.length > 0
      ? [`More skills you can load, by kind. ${SEARCH_TOOLS_TOOL_NAME} says what each is for:`, ...renderNamedOnly(namedOnly)]
      : [])
  ].join("\n");
}

// `nestedTools` is what exec can call this turn (empty when code mode is off); `loadable` is what
// enable_skill can still load, and is left out when the turn does not offer enable_skill.
export function buildToolsPromptDeltas(input: {
  nestedTools: FunctionTool[];
  loadable: LoadableCapability[];
  canEnableSkills: boolean;
}): ToolsPromptDelta[] {
  const catalog = [
    buildColdToolsSection(input.nestedTools),
    input.canEnableSkills ? buildLoadableSection(input.loadable, input.nestedTools.length > 0) : null
  ].filter((section): section is string => section !== null);
  return [
    { reason: WARM_TOOLS_PROMPT_REASON, content: buildWarmToolsPrompt(input.nestedTools) },
    { reason: TOOL_CATALOG_PROMPT_REASON, content: catalog.join("\n\n") }
  ].filter((delta) => delta.content.length > 0);
}
