import type { FunctionTool, Tool } from "openai/resources/responses/responses";
import { resolveToolPlacement } from "../agent-tools/index.js";
import { buildExecTool } from "./exec-tool.js";
import { SEARCH_TOOLS_TOOL } from "./search-tools-tool.js";

// In code mode every function tool that tool-placement.ts does not keep direct is called inside exec.
function isNestedTool(tool: Tool): tool is FunctionTool {
  return tool.type === "function" && resolveToolPlacement(tool.name).tier !== "direct";
}

export interface CodeModeToolSet {
  responseTools: Tool[];
  // Tools reachable only through exec this turn; empty when code mode changed nothing.
  nestedTools: FunctionTool[];
}

export function buildCodeModeToolSet(tools: Tool[], maxTimeoutSeconds: number): CodeModeToolSet {
  const nestedTools = tools.filter(isNestedTool);
  if (nestedTools.length === 0) {
    return { responseTools: tools, nestedTools: [] };
  }

  return {
    responseTools: [
      ...tools.filter((tool) => !isNestedTool(tool)),
      buildExecTool(maxTimeoutSeconds),
      SEARCH_TOOLS_TOOL
    ],
    nestedTools
  };
}
