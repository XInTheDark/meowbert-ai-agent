import type { FunctionTool } from "openai/resources/responses/responses";
import { EXEC_TOOL_NAME } from "./exec-tool.js";
import { isWarmTool } from "./tool-catalog.js";
import { renderToolSignature } from "./tool-signatures.js";

export const CODE_MODE_TOOLS_PROMPT_REASON = "code-mode-tools";

// Warm tools are documented in the system prompt rather than in exec's description: providers that
// translate the request for another API may cut a long tool description short.
export function buildCodeModeToolsPrompt(nestedTools: FunctionTool[]): string {
  const warmTools = nestedTools.filter(isWarmTool);
  if (warmTools.length === 0) return "";
  return [
    `Inside ${EXEC_TOOL_NAME}, pass large or quote-heavy text via \`inputs\` (read as \`inputs.<name>\`) and pipe it with \`tools.run_shell({ command: 'cat > "$TASK_DIR/file"', stdin: inputs.name })\` instead of embedding it in JS template literals or heredocs. If a large script fails and is saved under \`$TASK_SCRATCH_DIR/failed-exec/\`, patch it in place and re-run it with \`script_path\`.`,
    `Inside ${EXEC_TOOL_NAME}, these tools are async functions on \`tools\`:`,
    ...warmTools.map(renderToolSignature)
  ].join("\n\n");
}
