import type { Response, ResponseFunctionToolCall, ResponseOutputMessage } from "openai/resources/responses/responses";
import { applyPatchFunctionToolDefinition } from "../agent/apply-patch.js";

export type BridgeMcpContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string }
  | { type: "resource"; resource: { uri: string; mimeType: string; blob: string } };

export interface BridgeMcpToolResult {
  content: BridgeMcpContentBlock[];
  isError?: boolean;
}

export interface BridgeMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type BridgeCompletionMode =
  | "default"
  | "swarm_lane"
  | "workflow_response"
  | "workflow_review"
  | "notes_only";

export interface BridgePromptOptions {
  allowStagedMediaRead?: boolean;
  allowNativeFileViewing?: boolean;
  allowNativeWebTools?: boolean;
  completionMode?: BridgeCompletionMode;
  /** Meowbert tools the harness has as MCP tools of their own; the prompt's tool list leaves them out. */
  directToolNames?: readonly string[];
  /** True when ending chat text is posted to the user as a message (ACP driver), rather than staying unseen. */
  deliverEndingChatText?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const DATA_URL_BASE64_HEADER = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)(?:;[^,]*)?;base64$/i;
const WHITESPACE_PATTERN = /\s/;

const AUDIO_FORMAT_TO_MIME: Record<string, { mimeType: string; ext: string }> = {
  mp3: { mimeType: "audio/mpeg", ext: "mp3" },
  mpeg: { mimeType: "audio/mpeg", ext: "mp3" },
  wav: { mimeType: "audio/wav", ext: "wav" },
  ogg: { mimeType: "audio/ogg", ext: "ogg" },
  opus: { mimeType: "audio/opus", ext: "opus" },
  flac: { mimeType: "audio/flac", ext: "flac" },
  m4a: { mimeType: "audio/mp4", ext: "m4a" },
  aac: { mimeType: "audio/aac", ext: "aac" },
  webm: { mimeType: "audio/webm", ext: "webm" }
};

function parseBase64DataUrl(url: string): { mimeType: string; data: string } | null {
  const commaIndex = url.indexOf(",");
  if (commaIndex <= 5) return null;
  const headerMatch = DATA_URL_BASE64_HEADER.exec(url.slice(0, commaIndex));
  if (!headerMatch) return null;
  const rawData = url.slice(commaIndex + 1);
  if (!rawData) return null;
  const data = WHITESPACE_PATTERN.test(rawData) ? rawData.replace(/\s+/g, "") : rawData;
  return data ? { mimeType: headerMatch[1].toLowerCase(), data } : null;
}

function extractAudioPart(part: Record<string, unknown>): BridgeMcpContentBlock | null {
  const nested = isRecord(part.input_audio) ? part.input_audio : part;
  if (typeof nested.data !== "string" || !nested.data) return null;
  const rawFormat = typeof nested.format === "string" ? nested.format.trim().toLowerCase() : "wav";
  const mapped = AUDIO_FORMAT_TO_MIME[rawFormat] ?? { mimeType: `audio/${rawFormat || "mpeg"}`, ext: rawFormat || "bin" };
  const blob = WHITESPACE_PATTERN.test(nested.data) ? nested.data.replace(/\s+/g, "") : nested.data;
  if (!blob) return null;
  return {
    type: "resource",
    resource: { uri: `file:///attachments/audio.${mapped.ext}`, mimeType: mapped.mimeType, blob }
  };
}

export function extractTextAndImagesFromContent(content: unknown): { texts: string[]; images: BridgeMcpContentBlock[] } {
  if (typeof content === "string") {
    return { texts: content.trim() ? [content] : [], images: [] };
  }
  if (!Array.isArray(content)) {
    return { texts: [], images: [] };
  }
  const texts: string[] = [];
  const images: BridgeMcpContentBlock[] = [];
  for (const part of content) {
    if (!isRecord(part)) continue;
    if ((part.type === "input_text" || part.type === "output_text" || part.type === "text") && typeof part.text === "string") {
      if (part.text.trim()) texts.push(part.text);
    } else if (part.type === "input_image" && typeof part.image_url === "string") {
      const parsed = parseBase64DataUrl(part.image_url);
      if (parsed && parsed.mimeType.startsWith("image/")) {
        images.push({ type: "image", mimeType: parsed.mimeType, data: parsed.data });
      }
    } else if (part.type === "input_file" && typeof part.file_data === "string") {
      const parsed = parseBase64DataUrl(part.file_data);
      if (parsed) {
        const defaultName = parsed.mimeType === "application/pdf" ? "attachment.pdf" : "attachment";
        const filename = typeof part.filename === "string" && part.filename.trim()
          ? part.filename.trim()
          : defaultName;
        images.push({
          type: "resource",
          resource: { uri: `file:///attachments/${encodeURIComponent(filename)}`, mimeType: parsed.mimeType, blob: parsed.data }
        });
      }
    } else if (part.type === "input_audio") {
      const audio = extractAudioPart(part);
      if (audio) images.push(audio);
    }
  }
  return { texts, images };
}

export function normalizeBridgeTools(rawTools: unknown): BridgeMcpToolDefinition[] {
  if (!Array.isArray(rawTools)) return [];
  const definitions: BridgeMcpToolDefinition[] = [];
  const seen = new Set<string>();
  for (const raw of rawTools) {
    if (!isRecord(raw)) continue;
    const tool = raw.type === "custom" && raw.name === "apply_patch"
      ? (applyPatchFunctionToolDefinition as unknown as Record<string, unknown>)
      : raw;
    if (tool.type !== "function" || typeof tool.name !== "string" || seen.has(tool.name)) continue;
    seen.add(tool.name);
    const params = isRecord(tool.parameters)
      ? tool.parameters
      : { type: "object", properties: {}, additionalProperties: false };
    definitions.push({
      name: tool.name,
      description: typeof tool.description === "string" ? tool.description : `Meowbert tool ${tool.name}`,
      inputSchema: params
    });
  }
  return definitions;
}

function readOutputCallId(item: Record<string, unknown>): { callId: string; text: string } | null {
  if (item.type === "function_call_output" && typeof item.call_id === "string") {
    const text = typeof item.output === "string" ? item.output : JSON.stringify(item.output ?? "");
    return { callId: item.call_id, text };
  }
  if ((item.type === "custom_tool_call_output" || item.type === "apply_patch_call_output") && typeof item.call_id === "string") {
    const text = typeof item.output === "string" ? item.output : JSON.stringify(item.output ?? "");
    return { callId: item.call_id, text };
  }
  return null;
}

export function extractToolResultsFromRequestDelta(
  inputItems: unknown[],
  previousCount: number,
  pendingCallIds: readonly string[]
): Map<string, BridgeMcpToolResult> {
  const pendingSet = new Set(pendingCallIds);
  const results = new Map<string, BridgeMcpContentBlock[]>();
  const delta = inputItems.slice(Math.max(0, previousCount));
  let activeCallId: string | null = null;
  const trailingNotices: BridgeMcpContentBlock[] = [];

  for (const item of delta) {
    if (!isRecord(item)) continue;
    const output = readOutputCallId(item);
    if (output && pendingSet.has(output.callId)) {
      activeCallId = output.callId;
      const blocks = results.get(output.callId) ?? [];
      blocks.push({ type: "text", text: output.text });
      results.set(output.callId, blocks);
      continue;
    }
    if (typeof item.role === "string") {
      const { texts, images } = extractTextAndImagesFromContent(item.content);
      if (images.length > 0 && activeCallId) {
        const blocks = results.get(activeCallId) ?? [];
        blocks.push(...images);
        results.set(activeCallId, blocks);
      }
      if (texts.length > 0) {
        trailingNotices.push({ type: "text", text: `[Meowbert update]\n${texts.join("\n")}` });
      }
    }
  }

  const lastPendingId = pendingCallIds[pendingCallIds.length - 1] ?? null;
  if (lastPendingId && trailingNotices.length > 0) {
    const blocks = results.get(lastPendingId) ?? [];
    blocks.push(...trailingNotices);
    results.set(lastPendingId, blocks);
  }

  const mapped = new Map<string, BridgeMcpToolResult>();
  for (const callId of pendingCallIds) {
    const blocks = results.get(callId);
    mapped.set(callId, {
      content: blocks && blocks.length > 0 ? blocks : [{ type: "text", text: "Tool completed." }]
    });
  }
  return mapped;
}

/** The response of one harness turn: its tool calls, or the plain text it ended on in place of any. */
export function buildSyntheticBridgeResponse(
  responseId: string,
  calls: ReadonlyArray<{ callId: string; name: string; argumentsJson: string }>,
  text = ""
): Response {
  const toolCalls: ResponseFunctionToolCall[] = calls.map((call, index) => ({
    id: `${responseId}_fc_${index}`,
    type: "function_call",
    call_id: call.callId,
    name: call.name,
    arguments: call.argumentsJson,
    status: "completed"
  }));
  const message: ResponseOutputMessage[] = text
    ? [{
        id: `${responseId}_msg`,
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }]
      }]
    : [];
  const output = [...message, ...toolCalls];

  return {
    id: responseId,
    object: "response",
    created_at: Math.floor(Date.now() / 1000),
    status: "completed",
    error: null,
    incomplete_details: null,
    instructions: null,
    max_output_tokens: null,
    model: "meowbert-bridge",
    output,
    output_text: text,
    parallel_tool_calls: true,
    previous_response_id: null,
    reasoning: { effort: null, summary: null },
    store: false,
    temperature: null,
    text: { format: { type: "text" } },
    tool_choice: "auto",
    tools: [],
    top_p: null,
    truncation: "disabled",
    usage: undefined,
    user: undefined,
    metadata: {}
  } as unknown as Response;
}
