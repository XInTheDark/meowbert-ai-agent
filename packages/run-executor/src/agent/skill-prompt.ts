import type { FunctionTool, ResponseInputItem } from "openai/resources/responses/responses";
import { toSandboxText } from "@meowbert/shared/docker-sandbox";
import { RESPONSE_FUNCTION_TOOLS } from "../agent-tools/index.js";
import { EXEC_TOOL_NAME } from "../code-mode/exec-tool.js";
import { SEARCH_TOOLS_TOOL_NAME } from "../code-mode/search-tools-tool.js";
import { renderToolSummaryLine } from "../code-mode/tools-prompt.js";
import { renderToolDocumentation } from "../code-mode/tool-signatures.js";

const PROMPT_UPDATE_PREFIX = "[Prompt update] ";

// Above this size the update lists one line per tool and leaves the arguments to search_tools.
const FULL_DOCUMENTATION_MAX_CHARS = 4000;

function describeEnabledTools(tools: FunctionTool[], insideExec: boolean): string[] {
  if (!insideExec) {
    return ["New function tools:", tools.map(renderToolSummaryLine).join("\n")];
  }
  const documentation = tools.map(renderToolDocumentation).join("\n\n");
  if (documentation.length <= FULL_DOCUMENTATION_MAX_CHARS) {
    return [`New tools inside ${EXEC_TOOL_NAME}:`, documentation];
  }
  return [
    `New tools inside ${EXEC_TOOL_NAME}. Get a tool's arguments from ${SEARCH_TOOLS_TOOL_NAME} before you first call it:`,
    tools.map(renderToolSummaryLine).join("\n")
  ];
}

// `tools` are the definitions of what was loaded. `insideExec` is true in code mode, where the model
// has no definition to read, so a small set comes with its arguments.
export function buildSkillEnabledPromptDelta(input: {
  skillId: string;
  doc: string | null;
  tools: FunctionTool[];
  insideExec: boolean;
  kindLabel?: string;
}): string {
  const kindLabel = input.kindLabel ?? "Skill";
  const sections = [`${PROMPT_UPDATE_PREFIX}${kindLabel} enabled: ${input.skillId}`];

  if (input.tools.length > 0) {
    sections.push(
      ...describeEnabledTools(input.tools, input.insideExec),
      "If these tools are relevant, prefer using them directly instead of repeating setup work."
    );
  } else {
    sections.push("New function tools:\n- none");
  }

  if (input.doc) {
    sections.push(`${kindLabel} guidance:\n${input.doc}`);
  }

  return toSandboxText(sections.join("\n\n"));
}

// The definitions behind the names enable_skill returned: a skill's tools, or a built-in group's.
export function findEnabledTools(toolNames: string[], activeSkillTools: FunctionTool[]): FunctionTool[] {
  const byName = new Map([...RESPONSE_FUNCTION_TOOLS, ...activeSkillTools].map((tool) => [tool.name, tool]));
  return toolNames.map((name) => byName.get(name) ?? { type: "function", name, description: null, strict: true, parameters: null });
}

function promptItemText(item: ResponseInputItem): string | null {
  const record = item as { role?: unknown; content?: unknown };
  if (record.role !== "system" && record.role !== "developer") return null;
  if (typeof record.content === "string") return record.content;
  if (!Array.isArray(record.content)) return null;
  const first = record.content[0] as { text?: unknown } | undefined;
  return typeof first?.text === "string" ? first.text : null;
}

// Skills enabled in earlier runs leave their prompt update in history. Restoring them keeps the tools
// the conversation says exist, and the tool list (part of the cached prefix) matches the last run.
export function findSkillsEnabledInHistory(items: ResponseInputItem[]): string[] {
  const marker = `${PROMPT_UPDATE_PREFIX}Skill enabled: `;
  const skillIds = new Set<string>();
  for (const item of items) {
    const text = promptItemText(item);
    if (!text?.startsWith(marker)) continue;
    const skillId = text.slice(marker.length).split("\n", 1)[0].trim();
    if (skillId.length > 0) skillIds.add(skillId);
  }
  return [...skillIds];
}
