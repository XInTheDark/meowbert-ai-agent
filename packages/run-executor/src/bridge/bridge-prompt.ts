import {
  extractTextAndImagesFromContent,
  normalizeBridgeTools,
  type BridgeCompletionMode,
  type BridgeMcpContentBlock,
  type BridgeMcpToolResult,
  type BridgePromptOptions
} from "./bridge-mcp-translation.js";

// The prompt a harness receives for a model turn request, as parts. The initial prompt carries the
// whole request; a follow-up carries only what the harness has not seen. The system instructions
// come first, ahead of the header, which varies with how the session has to finish.

export const BRIDGE_PROMPT_SECTION_SEPARATOR = "\n\n---\n\n";

export type BridgePromptItemKind = "user" | "assistant" | "system" | "tool";

export interface BridgePromptItem {
  /** Position of the source item in the request's input. */
  index: number;
  kind: BridgePromptItemKind;
  role: string | null;
  /** The item's own text, without its label line. */
  body: string;
  text: string;
}

/** What the harness itself produced in the response before a follow-up, and so already holds. */
export interface BridgeOwnedTail {
  callIds: readonly string[];
  hasText: boolean;
}

export interface BridgeFollowUpSlice {
  /** Length of the request input the harness has already been given. */
  previousInputLength: number;
  ownedTail?: BridgeOwnedTail;
}

export interface BridgePromptParts {
  followUp: boolean;
  instructions: string | null;
  header: string | null;
  items: BridgePromptItem[];
  toolsFooter: string | null;
  media: BridgeMcpContentBlock[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function buildCompletionInstruction(mode: BridgeCompletionMode, deliverEndingChatText: boolean): string {
  switch (mode) {
    case "swarm_lane":
      return "Text written only in your chat window is invisible to your parent. Finish by calling `submit` via `meowbert_call_tool` (do not call `meowbert_final_response`).";
    case "workflow_response":
      return "Text written only in your chat window is invisible to the Meowbert user. Use `meowbert_send_message` for interim updates and finish this workflow step by calling `submit_response` via `meowbert_call_tool` (do not call `meowbert_final_response`).";
    case "workflow_review":
      return "Text written only in your chat window is invisible to the author and user. Finish your review by calling `submit_review` via `meowbert_call_tool` (do not call `meowbert_final_response`).";
    case "notes_only":
      return "This is an internal notes-only compaction turn; nothing you write reaches the user. Use only the notes tools via `meowbert_call_tool`, then stop without calling any completion tool.";
    default:
      if (deliverEndingChatText) {
        return "Use `meowbert_send_message` for interim updates and finish by calling `meowbert_final_response` (or `meowbert_wait` / `meowbert_stop_task`). Ending a turn with chat text posts it to the user as a message without finishing the run.";
      }
      return "Text written only in your chat window is invisible to the Meowbert user. Use `meowbert_send_message` for interim updates and finish by calling `meowbert_final_response` (or `meowbert_wait` / `meowbert_stop_task`).";
  }
}

export function buildStrictProxyHeader(options?: BridgePromptOptions): string {
  const allowStagedMediaRead = options?.allowStagedMediaRead === true;
  const allowNativeWebTools = options?.allowNativeWebTools === true;
  const lines = [
    "[Meowbert Bridge — Strict Proxy Mode]",
    "You are driving a remote Meowbert execution environment. Your local workspace is NOT the task filesystem."
  ];
  if (allowNativeWebTools) {
    lines.push(
      "Perform all workspace file reads, edits, shell commands, skill lookups, and artifact creation exclusively through Meowbert's MCP tools.",
      "Use your built-in `search_web` and `read_url_content` tools for web searches and fetching web pages."
    );
  } else {
    lines.push(
      "Perform all file reads, edits, shell commands, web searches, skill lookups, and artifact creation exclusively through Meowbert's MCP tools.",
      "Do not use your own built-in shell or web tools."
    );
  }
  if (allowStagedMediaRead && options?.allowNativeFileViewing !== false) {
    lines.push("To inspect any workspace file (image, PDF, audio, video, or document) natively, stage it via `view_file_native` inside `meowbert_exec`, then call `read_file` on the returned `staged_path` (or any staged attachment path returned by Meowbert). Never read unrelated local files.");
  } else if (allowStagedMediaRead) {
    lines.push("Call `read_file` on any staged attachment or media path returned by Meowbert to inspect it. Never read unrelated local files.");
  } else {
    lines.push("Do not use your own built-in file tools.");
  }
  lines.push(buildCompletionInstruction(options?.completionMode ?? "default", options?.deliverEndingChatText === true));
  return lines.join("\n");
}

interface ToolCallEntry {
  callId: string | null;
  name: string;
  payload: string;
}

function readToolCall(item: Record<string, unknown>): ToolCallEntry | null {
  const callId = typeof item.call_id === "string" ? item.call_id : null;
  if (item.type === "function_call" && typeof item.name === "string") {
    return { callId, name: item.name, payload: typeof item.arguments === "string" ? item.arguments : "{}" };
  }
  if (item.type === "custom_tool_call" && typeof item.name === "string") {
    return { callId, name: item.name, payload: typeof item.input === "string" ? item.input : JSON.stringify(item.input ?? "") };
  }
  if (item.type === "apply_patch_call") {
    const operation = typeof item.operation === "string" ? item.operation : JSON.stringify(item.operation ?? {});
    return { callId, name: "apply_patch", payload: operation };
  }
  return null;
}

function readToolOutput(item: Record<string, unknown>): { callId: string; output: string } | null {
  const isOutput = item.type === "function_call_output"
    || item.type === "custom_tool_call_output"
    || item.type === "apply_patch_call_output";
  if (!isOutput || typeof item.call_id !== "string") return null;
  return { callId: item.call_id, output: typeof item.output === "string" ? item.output : JSON.stringify(item.output ?? "") };
}

function kindForRole(role: string): BridgePromptItemKind {
  if (role === "user") return "user";
  if (role === "assistant") return "assistant";
  return "system";
}

// Formats request input items from `startIndex` on. Each tool call gets its position among the
// request's calls as a number, so an output names its call without repeating the provider call id.
// The harness's own tail is left out: its call lines, and the text it ended the last turn on.
function formatInputItems(
  inputItems: unknown[],
  startIndex: number,
  ownedTail?: BridgeOwnedTail
): { items: BridgePromptItem[]; media: BridgeMcpContentBlock[] } {
  const ownCallIds = new Set(ownedTail?.callIds ?? []);
  let ownTextPending = ownedTail?.hasText === true;
  const callsById = new Map<string, { number: number; name: string }>();
  const items: BridgePromptItem[] = [];
  const media: BridgeMcpContentBlock[] = [];
  let callCount = 0;

  inputItems.forEach((item, index) => {
    if (!isRecord(item)) return;
    const call = readToolCall(item);
    if (call) {
      callCount += 1;
      if (call.callId) callsById.set(call.callId, { number: callCount, name: call.name });
      if (index < startIndex || (call.callId && ownCallIds.has(call.callId))) return;
      ownTextPending = false;
      const text = `[Prior tool call #${callCount}: ${call.name}] ${call.payload}`;
      items.push({ index, kind: "tool", role: null, body: text, text });
      return;
    }
    if (index < startIndex) return;
    const output = readToolOutput(item);
    if (output) {
      if (!ownCallIds.has(output.callId)) ownTextPending = false;
      const source = callsById.get(output.callId);
      const label = !source
        ? "[Prior tool output]"
        : ownCallIds.has(output.callId)
          ? `[Output of your ${source.name} call]`
          : `[Prior tool output #${source.number}]`;
      const text = `${label}\n${output.output}`;
      items.push({ index, kind: "tool", role: null, body: text, text });
      return;
    }
    if (typeof item.role !== "string") return;
    if (item.role === "assistant" && ownTextPending) {
      ownTextPending = false;
      return;
    }
    if (item.role === "user") ownTextPending = false;
    const { texts, images } = extractTextAndImagesFromContent(item.content);
    media.push(...images);
    const body = texts.join("\n").trim();
    if (!body) return;
    items.push({ index, kind: kindForRole(item.role), role: item.role, body, text: `### ${item.role.toUpperCase()}\n${body}` });
  });
  return { items, media };
}

function buildToolsFooter(body: Record<string, unknown>, options?: BridgePromptOptions): string | null {
  const direct = new Set(options?.directToolNames ?? []);
  const names = normalizeBridgeTools(body.tools).map((tool) => tool.name).filter((name) => !direct.has(name));
  if (names.length === 0) return null;
  return `### AVAILABLE MEOWBERT TOOLS\n${names.join(", ")}\nCall \`meowbert_list_tools\` to inspect full JSON schemas for any tool not directly exposed in your MCP tool list, and invoke it via \`meowbert_call_tool\`.`;
}

/** The whole request as the first prompt of a harness session. */
export function buildInitialBridgePromptParts(
  body: Record<string, unknown>,
  options?: BridgePromptOptions
): BridgePromptParts {
  const instructions = typeof body.instructions === "string" && body.instructions.trim()
    ? `### SYSTEM INSTRUCTIONS\n${body.instructions.trim()}`
    : null;
  const { items, media } = formatInputItems(Array.isArray(body.input) ? body.input : [], 0);
  return {
    followUp: false,
    instructions,
    header: buildStrictProxyHeader(options),
    items,
    toolsFooter: buildToolsFooter(body, options),
    media
  };
}

/** What a harness session that already holds the request up to `previousInputLength` has not seen. */
export function buildFollowUpBridgePromptParts(
  body: Record<string, unknown>,
  slice: BridgeFollowUpSlice
): BridgePromptParts {
  const inputItems = Array.isArray(body.input) ? body.input : [];
  const { items, media } = formatInputItems(inputItems, Math.max(0, slice.previousInputLength), slice.ownedTail);
  return { followUp: true, instructions: null, header: null, items, toolsFooter: null, media };
}

export function renderBridgePromptParts(parts: BridgePromptParts): string {
  const sections = [parts.instructions, parts.header, ...parts.items.map((item) => item.text), parts.toolsFooter]
    .filter((section): section is string => Boolean(section));
  if (sections.length > 0) return sections.join(BRIDGE_PROMPT_SECTION_SEPARATOR);
  return parts.media.length > 0 ? "Continue with the attached files." : "Continue the task.";
}

export function bridgePromptToolResult(parts: BridgePromptParts): BridgeMcpToolResult {
  return { content: [{ type: "text", text: renderBridgePromptParts(parts) }, ...parts.media] };
}
