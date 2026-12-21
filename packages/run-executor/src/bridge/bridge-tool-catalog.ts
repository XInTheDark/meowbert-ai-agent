import type { FunctionTool } from "openai/resources/responses/responses";
import { BRIDGE_MAX_RUN_SHELL_TIMEOUT_SECONDS, type BridgeToolMode } from "@meowbert/shared";
import {
  buildWaitFunctionTool,
  ENABLE_SKILL_TOOL_NAME,
  FINAL_RESPONSE_TOOL_NAME,
  RESPONSE_FUNCTION_TOOLS,
  SEND_MESSAGE_TOOL_NAME,
  STOP_TASK_TOOL_NAME,
  UPDATE_PROGRESS_TOOL,
  WAIT_TOOL_NAME
} from "../agent-tools/index.js";
import { withOrganizationFinalResponse } from "../agent-tools/conversation-organization.js";
import { buildExecTool } from "../code-mode/exec-tool.js";
import { SEARCH_TOOLS_TOOL } from "../code-mode/search-tools-tool.js";

export interface StaticMcpToolSpec {
  mcpName: string;
  meowbertToolName?: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const SESSION_CODE_PROP = {
  session_code: {
    type: "string",
    description: "The Meowbert bridge session code from the handoff prompt (e.g. mb_1a2b3c4d)."
  }
};

function requireBuiltinTool(name: string): FunctionTool {
  const tool = RESPONSE_FUNCTION_TOOLS.find((entry) => entry.name === name);
  if (!tool) {
    throw new Error(`Missing built-in executor tool definition for "${name}".`);
  }
  return tool;
}

// The catalog is shared by every bridge session, so it carries the conversation organization fields
// as optional: runs with organization on need them, the rest ignore them.
function bridgeFinalResponseTool(): FunctionTool {
  const base = requireBuiltinTool(FINAL_RESPONSE_TOOL_NAME);
  const withOrganization = withOrganizationFinalResponse(base);
  return { ...withOrganization, parameters: { ...withOrganization.parameters, required: base.parameters?.required } };
}

function isNullable(property: unknown): boolean {
  const type = (property as { type?: unknown } | null | undefined)?.type;
  return Array.isArray(type) && type.includes("null");
}

// MCP has no strict mode, so nullable keys are optional here: a client made to send them tends to
// send the text "null". Dispatch fills omitted ones back in before the handler validates the call.
function wrapExecutorTool(mcpName: string, tool: FunctionTool): StaticMcpToolSpec {
  const params = (tool.parameters ?? {}) as Record<string, unknown>;
  const existingProperties = params.properties && typeof params.properties === "object"
    ? params.properties as Record<string, unknown>
    : {};
  const existingRequired = Array.isArray(params.required)
    ? params.required.filter((entry): entry is string => typeof entry === "string" && !isNullable(existingProperties[entry]))
    : [];

  return {
    mcpName,
    meowbertToolName: tool.name,
    description: tool.description ?? `Meowbert tool ${tool.name}`,
    inputSchema: {
      ...params,
      type: "object",
      properties: { ...SESSION_CODE_PROP, ...existingProperties },
      required: ["session_code", ...existingRequired],
      additionalProperties: false
    }
  };
}

export const BRIDGE_META_TOOLS: StaticMcpToolSpec[] = [
  {
    mcpName: "meowbert_start",
    description: "Claim a waiting Meowbert bridge session and receive the full task instructions, conversation history, strict-proxy rules, and available tools.",
    inputSchema: {
      type: "object",
      properties: SESSION_CODE_PROP,
      required: ["session_code"],
      additionalProperties: false
    }
  },
  {
    mcpName: "meowbert_list_tools",
    description: "List the Meowbert tools to call through meowbert_call_tool, with their JSON schemas. Find the tools that run inside exec with meowbert_search_tools.",
    inputSchema: {
      type: "object",
      properties: SESSION_CODE_PROP,
      required: ["session_code"],
      additionalProperties: false
    }
  },
  {
    mcpName: "meowbert_call_tool",
    description: "Invoke any enabled Meowbert tool by name (including skills, live Drive sync, canvas, scheduling, and workflow tools).",
    inputSchema: {
      type: "object",
      properties: {
        ...SESSION_CODE_PROP,
        tool_name: { type: "string", description: "Exact Meowbert tool name from meowbert_list_tools." },
        arguments: { type: "object", description: "Arguments object for the Meowbert tool.", additionalProperties: true }
      },
      required: ["session_code", "tool_name"],
      additionalProperties: false
    }
  }
];

// Bridge runs always use code mode, so this mirrors a code-mode turn's direct tools. Shell, file
// viewing, artifacts, memory and web search run inside exec, or through meowbert_call_tool.
export const BRIDGE_CORE_PROXY_TOOLS: StaticMcpToolSpec[] = [
  wrapExecutorTool("meowbert_exec", buildExecTool(BRIDGE_MAX_RUN_SHELL_TIMEOUT_SECONDS)),
  wrapExecutorTool("meowbert_search_tools", SEARCH_TOOLS_TOOL),
  wrapExecutorTool("meowbert_update_progress", UPDATE_PROGRESS_TOOL),
  wrapExecutorTool(`meowbert_${SEND_MESSAGE_TOOL_NAME}`, requireBuiltinTool(SEND_MESSAGE_TOOL_NAME)),
  wrapExecutorTool(`meowbert_${FINAL_RESPONSE_TOOL_NAME}`, bridgeFinalResponseTool()),
  wrapExecutorTool(`meowbert_${WAIT_TOOL_NAME}`, buildWaitFunctionTool(false)),
  wrapExecutorTool(`meowbert_${STOP_TASK_TOOL_NAME}`, requireBuiltinTool(STOP_TASK_TOOL_NAME)),
  wrapExecutorTool(`meowbert_${ENABLE_SKILL_TOOL_NAME}`, requireBuiltinTool(ENABLE_SKILL_TOOL_NAME))
];

const CORE_PROXY_BY_MCP_NAME = new Map(
  BRIDGE_CORE_PROXY_TOOLS.map((spec) => [spec.mcpName, spec.meowbertToolName!])
);

export interface BridgeToolCatalogOptions {
  /** Omit `session_code` from tool schemas when the transport supplies `X-Meowbert-Session-Code` on every call. */
  omitSessionCode?: boolean;
  /** Omit `meowbert_start` when the driver claims the session in-process and passes the prompt directly. */
  omitStartTool?: boolean;
}

function stripSessionCode(spec: StaticMcpToolSpec): StaticMcpToolSpec {
  const schema = spec.inputSchema as { properties?: Record<string, unknown>; required?: unknown[] };
  const { session_code: _omitted, ...restProperties } = schema.properties ?? {};
  const required = Array.isArray(schema.required)
    ? schema.required.filter((key) => key !== "session_code")
    : [];
  return {
    ...spec,
    inputSchema: {
      ...spec.inputSchema,
      properties: restProperties,
      required
    }
  };
}

export function listBridgeMcpTools(
  mode: BridgeToolMode,
  options?: BridgeToolCatalogOptions
): StaticMcpToolSpec[] {
  const base = mode === "compact"
    ? BRIDGE_META_TOOLS
    : [...BRIDGE_META_TOOLS, ...BRIDGE_CORE_PROXY_TOOLS];
  const filtered = options?.omitStartTool
    ? base.filter((spec) => spec.mcpName !== "meowbert_start")
    : base;
  return options?.omitSessionCode ? filtered.map(stripSessionCode) : filtered;
}

/** The Meowbert tools a harness has as MCP tools of their own in this mode, by Meowbert name. */
export function listDirectMeowbertToolNames(mode: BridgeToolMode): string[] {
  return mode === "compact" ? [] : BRIDGE_CORE_PROXY_TOOLS.map((spec) => spec.meowbertToolName!);
}

export function resolveCoreMeowbertToolName(mcpName: string): string | null {
  return CORE_PROXY_BY_MCP_NAME.get(mcpName) ?? null;
}
