import { parseInlineArtifact, type InlineArtifact } from "./inline-artifacts.js";
import type { DisplaySourceMessage, DisplayToolMessage, InlineResponseSegment } from "./task-message-display-types.js";

const MIN_FINAL_RESPONSE_OVERLAP_CHARS = 40;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMaybeJson(raw: string): unknown | null {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function parseFinalResponseArguments(value: unknown): { response: string; partial: boolean } | null {
  if (typeof value !== "string") {
    return null;
  }

  const parsed = parseMaybeJson(value);
  if (!isRecord(parsed) || typeof parsed.response !== "string") {
    return null;
  }

  return {
    response: parsed.response.trim(),
    partial: parsed.partial === true
  };
}

function isInlineResponseToolCallItem(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && (value.type === "function_call" || value.type === "custom_tool_call");
}

function isFinalResponseItem(value: unknown): boolean {
  return isRecord(value) && value.type === "function_call" && value.name === "final_response";
}

// A final_response the worker rejected (for example, a Long Horizon agent delivering before review approval)
// never reached the user, so its text must not render as the answer.
function collectRejectedCallIds(items: unknown[]): Set<string> {
  const rejected = new Set<string>();
  for (const item of items) {
    if (!isRecord(item) || item.type !== "function_call_output" || typeof item.call_id !== "string") {
      continue;
    }
    const output = typeof item.output === "string" ? parseMaybeJson(item.output) : null;
    if (isRecord(output) && typeof output.error === "string") {
      rejected.add(item.call_id);
    }
  }
  return rejected;
}

// A swarm reply held for an automatic Check stays visible, but as a draft rather than the answer.
function collectHeldForCheckCallIds(items: unknown[]): Set<string> {
  const held = new Set<string>();
  for (const item of items) {
    if (!isRecord(item) || item.type !== "function_call_output" || typeof item.call_id !== "string") {
      continue;
    }
    const output = typeof item.output === "string" ? parseMaybeJson(item.output) : null;
    if (isRecord(output) && output.held_for_check === true) {
      held.add(item.call_id);
    }
  }
  return held;
}

function withoutRejectedFinalResponses(items: unknown[]): unknown[] {
  const rejected = collectRejectedCallIds(items);
  if (rejected.size === 0) {
    return items;
  }
  return items.filter((item) => !(
    isFinalResponseItem(item)
    && typeof (item as { call_id?: unknown }).call_id === "string"
    && rejected.has((item as { call_id: string }).call_id)
  ));
}

function findLargestTextOverlap(left: string, right: string): number {
  const maxOverlap = Math.min(left.length, right.length);
  for (let overlap = maxOverlap; overlap >= MIN_FINAL_RESPONSE_OVERLAP_CHARS; overlap -= 1) {
    if (left.endsWith(right.slice(0, overlap))) {
      return overlap;
    }
  }

  return 0;
}

function appendFinalResponseTextSegment(current: string, next: string): string {
  if (current.length === 0) {
    return next;
  }
  if (next.length === 0 || current.endsWith(next)) {
    return current;
  }
  if (next.startsWith(current)) {
    return next;
  }

  const overlap = findLargestTextOverlap(current, next);
  if (overlap > 0) {
    return `${current}${next.slice(overlap)}`;
  }

  return `${current}\n\n${next}`;
}

function getInlineResponseWindowItems(items: unknown[]): unknown[] {
  let lastFinalIndex = -1;
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (!isFinalResponseItem(items[index])) {
      continue;
    }

    const parsed = parseFinalResponseArguments((items[index] as { arguments?: unknown }).arguments);
    if (parsed && !parsed.partial) {
      lastFinalIndex = index;
      break;
    }
  }

  if (lastFinalIndex === -1) {
    return items;
  }

  let previousFinalIndex = -1;
  for (let index = lastFinalIndex - 1; index >= 0; index -= 1) {
    if (!isFinalResponseItem(items[index])) {
      continue;
    }

    const parsed = parseFinalResponseArguments((items[index] as { arguments?: unknown }).arguments);
    if (parsed && !parsed.partial) {
      previousFinalIndex = index;
      break;
    }
  }

  return items.slice(previousFinalIndex + 1, lastFinalIndex + 1);
}

function pushTextSegment(segments: InlineResponseSegment[], id: string, text: string, draft: boolean): void {
  const previous = segments[segments.length - 1];
  if (previous?.kind !== "text") {
    segments.push(draft ? { kind: "text", id, text, draft: true } : { kind: "text", id, text });
    return;
  }

  previous.text = appendFinalResponseTextSegment(previous.text, text);
  if (draft) {
    previous.draft = true;
  }
}

function getToolMessageInlineArtifact(message: DisplayToolMessage | undefined): InlineArtifact | null {
  if (!message) {
    return null;
  }
  const content = message.content_json;
  return parseInlineArtifact(content.inline_artifact)
    ?? parseInlineArtifact(isRecord(content.response_function_output) ? content.response_function_output.output : null)
    ?? parseInlineArtifact(isRecord(content.response_custom_tool_output) ? content.response_custom_tool_output.output : null);
}

export function getInlineArtifactIdentity(
  artifact: InlineArtifact,
  callId: string | null = null
): string {
  const normalizedCallId = callId?.trim();
  if (normalizedCallId) {
    return `call:${normalizedCallId}`;
  }

  return `artifact:${artifact.type}:${artifact.canvasId ? `${artifact.canvasId}/` : ""}${artifact.relativePath}`;
}

export function buildInlineResponseArtifactIdentities(
  message: DisplaySourceMessage,
  toolMessages: DisplayToolMessage[]
): string[] {
  const identities = new Set<string>();
  if (message.role !== "assistant" || !Array.isArray(message.content_json.response_items)) {
    return [];
  }

  const toolMessagesByCallId = new Map<string, DisplayToolMessage>();
  for (const toolMessage of toolMessages) {
    const callId = typeof toolMessage.content_json.callId === "string" ? toolMessage.content_json.callId : null;
    if (callId) {
      toolMessagesByCallId.set(callId, toolMessage);
    }
  }

  message.content_json.response_items.forEach((item, index) => {
    if (!isInlineResponseToolCallItem(item)) {
      return;
    }

    const callId = typeof item.call_id === "string" ? item.call_id : `call-${index}`;
    const artifact = getToolMessageInlineArtifact(toolMessagesByCallId.get(callId));
    if (artifact) {
      identities.add(getInlineArtifactIdentity(artifact, callId));
      identities.add(getInlineArtifactIdentity(artifact));
    }
  });

  return [...identities];
}

// Whether the message delivered a final_response the user received as the run's answer, rather
// than an update sent mid-run or a reply rejected or held for Check.
export function buildDeliversAnswer(message: DisplaySourceMessage): boolean {
  const items = message.content_json.response_items;
  if (message.role !== "assistant" || !Array.isArray(items)) {
    return false;
  }
  const held = collectHeldForCheckCallIds(items);
  return withoutRejectedFinalResponses(items).some((item) => isFinalResponseItem(item)
    && !held.has(String((item as { call_id?: unknown }).call_id)));
}

export function buildInlineResponseSegments(
  message: DisplaySourceMessage,
  toolMessages: DisplayToolMessage[]
): InlineResponseSegment[] {
  if (message.role !== "assistant" || !Array.isArray(message.content_json.response_items)) {
    return [];
  }

  const toolMessagesByCallId = new Map<string, DisplayToolMessage>();
  for (const toolMessage of toolMessages) {
    const callId = typeof toolMessage.content_json.callId === "string" ? toolMessage.content_json.callId : null;
    if (callId) {
      toolMessagesByCallId.set(callId, toolMessage);
    }
  }

  const segments: InlineResponseSegment[] = [];
  const heldCallIds = collectHeldForCheckCallIds(message.content_json.response_items);
  getInlineResponseWindowItems(withoutRejectedFinalResponses(message.content_json.response_items)).forEach((item, index) => {
    if (!isInlineResponseToolCallItem(item)) {
      return;
    }

    const callId = typeof item.call_id === "string" ? item.call_id : `call-${index}`;
    const name = typeof item.name === "string" ? item.name : null;
    if (item.type === "function_call" && name === "final_response") {
      const parsed = parseFinalResponseArguments(item.arguments);
      if (parsed && parsed.response.length > 0) {
        pushTextSegment(segments, `${message.id}:partial:${callId}`, parsed.response, heldCallIds.has(callId));
      }
      return;
    }

    const artifact = getToolMessageInlineArtifact(toolMessagesByCallId.get(callId));
    if (artifact) {
      segments.push({ kind: "artifact", id: `${message.id}:artifact:${callId}`, artifact });
    }
  });

  return segments;
}
