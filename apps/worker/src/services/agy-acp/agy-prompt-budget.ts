import fs from "node:fs/promises";
import path from "node:path";
import {
  BRIDGE_PROMPT_SECTION_SEPARATOR,
  renderBridgePromptParts,
  type BridgePromptItem,
  type BridgePromptParts
} from "@meowbert/run-executor/bridge/index";

// agy acp (v1.5.22) silently truncates USER_INPUT at 192,000 bytes from the tail.
// Keep inline session/prompt payloads well below that ceiling with safe headroom.
export const DEFAULT_AGY_PROMPT_MAX_BYTES = 140_000;

const SETUP_UPDATE_PREFIX = "[Current task setup]\n";
const SECTION_SEPARATOR = BRIDGE_PROMPT_SECTION_SEPARATOR;
const MIN_CONVERSATION_BUDGET_BYTES = 45_000;
const MAX_INLINE_INSTRUCTIONS_BYTES = 85_000;
const MAX_INLINE_TOOL_ITEM_BYTES = 6_000;
const MAX_INLINE_MEDIA_POINTERS_BYTES = 8_000;

export interface PrepareAgyPromptInput {
  parts: BridgePromptParts;
  /** One line per file staged for this prompt, telling the model where to read it. */
  mediaPointers: string[];
  mediaDir: string;
  nextFileIndex: () => number;
  maxBytes?: number;
}

export interface PreparedAgyPrompt {
  promptText: string;
  stagedContextPath: string | null;
  trimmed: boolean;
}

interface BudgetItem {
  index: number;
  kind: BridgePromptItem["kind"];
  text: string;
  bytes: number;
}

export function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

function sliceUtf8Prefix(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return "";
  if (utf8Bytes(text) <= maxBytes) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (utf8Bytes(text.slice(0, mid)) <= maxBytes) lo = mid;
    else hi = mid - 1;
  }
  if (lo > 0) {
    const code = text.charCodeAt(lo - 1);
    if (code >= 0xd800 && code <= 0xdbff) lo -= 1;
  }
  return text.slice(0, lo);
}

function sliceUtf8Suffix(text: string, maxBytes: number): string {
  if (maxBytes <= 0 || !text) return "";
  if (utf8Bytes(text) <= maxBytes) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (utf8Bytes(text.slice(mid)) <= maxBytes) hi = mid;
    else lo = mid + 1;
  }
  if (hi < text.length) {
    const code = text.charCodeAt(hi);
    if (code >= 0xdc00 && code <= 0xdfff) hi += 1;
  }
  return text.slice(hi);
}

function trimWithHeadAndTail(text: string, maxBytes: number, marker: string): string {
  if (utf8Bytes(text) <= maxBytes) return text;
  const wrappedMarker = `\n${marker}\n`;
  const markerBytes = utf8Bytes(wrappedMarker);
  if (maxBytes <= markerBytes + 32) {
    return sliceUtf8Prefix(marker, maxBytes);
  }
  const contentBudget = maxBytes - markerBytes;
  const headBudget = Math.floor(contentBudget * 0.6);
  const tailBudget = contentBudget - headBudget;
  const head = sliceUtf8Prefix(text, headBudget);
  const tail = tailBudget >= 128 ? sliceUtf8Suffix(text, tailBudget) : "";
  return tail ? `${head}${wrappedMarker}${tail}` : `${head}\n${marker}`;
}

function formatKb(bytes: number): string {
  return Math.max(1, Math.round(bytes / 1024)).toString();
}

function isSetupUpdate(item: BridgePromptItem): boolean {
  return item.role === "developer" && item.body.startsWith(SETUP_UPDATE_PREFIX);
}

// The setup is the system instructions plus the task's setup notes: the latest
// [Current task setup] note when there is one, which replaces the earlier ones, or else the system
// items an initial prompt opens with. Everything else is conversation.
function splitSetupAndConversation(parts: BridgePromptParts): { setupSections: string[]; conversation: BudgetItem[] } {
  const setupSections: string[] = parts.instructions ? [parts.instructions] : [];
  const latestSetupUpdate = [...parts.items].reverse().find(isSetupUpdate);
  let firstConversationIdx = 0;
  if (!parts.followUp) {
    while (firstConversationIdx < parts.items.length && parts.items[firstConversationIdx].kind === "system") {
      firstConversationIdx += 1;
    }
  }
  if (latestSetupUpdate) {
    setupSections.push(latestSetupUpdate.text);
  } else {
    setupSections.push(...parts.items.slice(0, firstConversationIdx).map((item) => item.text));
  }
  const conversation = parts.items
    .slice(firstConversationIdx)
    .filter((item) => !isSetupUpdate(item))
    .map((item) => ({ index: item.index, kind: item.kind, text: item.text, bytes: utf8Bytes(item.text) }));
  return { setupSections, conversation };
}

function buildMediaPointersSection(extraBlocks: string[], budgetBytes: number): string | null {
  if (extraBlocks.length === 0 || budgetBytes <= 0) return null;
  const kept: string[] = [];
  let used = 0;
  for (let i = extraBlocks.length - 1; i >= 0; i -= 1) {
    const block = extraBlocks[i];
    const cost = utf8Bytes(block) + (kept.length > 0 ? 2 : 0);
    if (used + cost > budgetBytes) break;
    kept.unshift(block);
    used += cost;
  }
  return kept.length > 0 ? kept.join("\n\n") : null;
}

function selectConversationItems(
  items: BudgetItem[],
  budgetBytes: number,
  stagedPath: string
): Map<number, string> {
  const selected = new Map<number, string>();
  if (items.length === 0 || budgetBytes <= 0) return selected;

  const sepBytes = utf8Bytes(SECTION_SEPARATOR);
  let remaining = budgetBytes;

  const trySelect = (item: BudgetItem, maxItemBytes: number): void => {
    if (selected.has(item.index) || remaining < 256) return;
    const overhead = selected.size > 0 ? sepBytes : 0;
    const allowed = Math.min(maxItemBytes, remaining - overhead);
    if (allowed < 200) return;
    let text = item.text;
    if (utf8Bytes(text) > allowed) {
      const marker = `[... truncated from ${formatKb(item.bytes)} KB; full content in ${stagedPath} ...]`;
      text = trimWithHeadAndTail(text, allowed, marker);
    }
    const used = utf8Bytes(text) + overhead;
    if (used > remaining) return;
    selected.set(item.index, text);
    remaining -= used;
  };

  // Tier 1: Always preserve the latest user message first.
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].kind === "user") {
      const latestCap = Math.max(2_048, Math.floor(budgetBytes * 0.75));
      trySelect(items[i], latestCap);
      break;
    }
  }

  // Tier 2: Preserve remaining user, assistant, and non-setup system/developer messages, newest first.
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].kind === "tool") continue;
    const turnCap = Math.max(2_048, Math.floor(remaining * 0.8));
    trySelect(items[i], turnCap);
  }

  // Tier 3: Fill remaining budget with recent tool calls/outputs, newest first.
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i].kind !== "tool") continue;
    if (remaining < 512) break;
    trySelect(items[i], MAX_INLINE_TOOL_ITEM_BYTES);
  }

  return selected;
}

function assembleConversationWithOmissions(
  items: BudgetItem[],
  selected: Map<number, string>,
  stagedPath: string
): string[] {
  const sections: string[] = [];
  let omittedCount = 0;
  let omittedBytes = 0;

  const flushOmitted = (): void => {
    if (omittedCount === 0) return;
    sections.push(
      `[... omitted ${omittedCount} earlier item(s) (~${formatKb(omittedBytes)} KB); read ${stagedPath} via read_file or call view_task_history if needed ...]`
    );
    omittedCount = 0;
    omittedBytes = 0;
  };

  for (const item of items) {
    const kept = selected.get(item.index);
    if (kept !== undefined) {
      flushOmitted();
      sections.push(kept);
    } else {
      omittedCount += 1;
      omittedBytes += item.bytes;
    }
  }
  flushOmitted();
  return sections;
}

function shrinkSelectedToFit(
  conversation: BudgetItem[],
  selected: Map<number, string>,
  render: () => string,
  maxBytes: number
): string {
  const latestUserIndex = [...conversation].reverse().find((item) => item.kind === "user")?.index ?? -1;
  const droppableIndices = [
    ...conversation.filter((item) => item.kind === "tool" && selected.has(item.index)).map((item) => item.index),
    ...conversation
      .filter((item) => item.kind !== "tool" && item.index !== latestUserIndex && selected.has(item.index))
      .map((item) => item.index)
  ];

  let assembled = render();
  while (utf8Bytes(assembled) > maxBytes && droppableIndices.length > 0) {
    selected.delete(droppableIndices.shift()!);
    assembled = render();
  }
  return assembled;
}

function buildSetupText(setupSections: string[], budgetBytes: number, stagedPath: string): string | null {
  if (setupSections.length === 0 || budgetBytes < 512) return null;
  const combined = setupSections.join(SECTION_SEPARATOR);
  if (utf8Bytes(combined) <= budgetBytes) return combined;
  const marker = `[... instructions trimmed from ${formatKb(utf8Bytes(combined))} KB; read full instructions from ${stagedPath} via read_file ...]`;
  return trimWithHeadAndTail(combined, budgetBytes, marker);
}

function buildBudgetedPrompt(input: {
  parts: BridgePromptParts;
  mediaPointers: string[];
  stagedPath: string;
  rawBytes: number;
  rawLines: number;
  maxBytes: number;
}): string {
  const { parts, stagedPath, maxBytes } = input;
  const overflowNotice = [
    `[Full untruncated prompt (${formatKb(input.rawBytes)} KB, ${input.rawLines} lines) was staged at ${stagedPath} because it exceeded the inline prompt limit.]`,
    "Active instructions, recent turns, and the latest request are included below. Only call `read_file` on that staged path (with `StartLine`/`EndLine`) or `view_task_history` if you need omitted older details."
  ].join("\n");
  const mediaBudget = Math.min(MAX_INLINE_MEDIA_POINTERS_BYTES, Math.floor(maxBytes * 0.1));
  const mediaFooter = buildMediaPointersSection(input.mediaPointers, mediaBudget);

  const fixedSections = [parts.header, overflowNotice, parts.toolsFooter, mediaFooter].filter((s): s is string => Boolean(s));
  const sepBytes = utf8Bytes(SECTION_SEPARATOR);
  const fixedBytes = fixedSections.reduce((sum, s) => sum + utf8Bytes(s), 0) + sepBytes * (fixedSections.length + 2);

  const { setupSections, conversation } = splitSetupAndConversation(parts);
  const remainingAfterFixed = Math.max(0, maxBytes - fixedBytes);
  const minConvReserve = Math.min(MIN_CONVERSATION_BUDGET_BYTES, Math.floor(remainingAfterFixed * 0.45));
  const setupBudget = Math.max(0, Math.min(MAX_INLINE_INSTRUCTIONS_BYTES, remainingAfterFixed - minConvReserve));
  const setupText = buildSetupText(setupSections, setupBudget, stagedPath);

  const setupBytes = setupText ? utf8Bytes(setupText) + sepBytes : 0;
  // Reserve headroom for omission markers inserted between kept conversation items.
  const omissionReserve = Math.min(2_048, Math.floor(remainingAfterFixed * 0.05));
  const convBudget = Math.max(0, remainingAfterFixed - setupBytes - omissionReserve);

  const selected = selectConversationItems(conversation, convBudget, stagedPath);
  // The setup leads, as the system instructions do in a prompt that fits.
  const render = (): string => {
    const convSections = assembleConversationWithOmissions(conversation, selected, stagedPath);
    return [setupText, parts.header, overflowNotice, ...convSections, parts.toolsFooter, mediaFooter]
      .filter((section): section is string => Boolean(section))
      .join(SECTION_SEPARATOR);
  };

  return shrinkSelectedToFit(conversation, selected, render, maxBytes);
}

function enforceHardByteLimit(text: string, maxBytes: number, stagedPath: string): string {
  if (utf8Bytes(text) <= maxBytes) return text;
  const marker = `[... prompt trimmed to fit ACP inline limit; complete untruncated prompt is staged at ${stagedPath} (read via read_file with StartLine/EndLine) ...]`;
  return trimWithHeadAndTail(text, maxBytes, marker);
}

async function stageFullPromptText(
  mediaDir: string,
  nextFileIndex: () => number,
  rawPromptText: string
): Promise<string> {
  await fs.mkdir(mediaDir, { recursive: true, mode: 0o700 });
  const seq = String(nextFileIndex()).padStart(3, "0");
  const stagedPath = path.join(mediaDir, `prompt-context-${seq}.md`);
  await fs.writeFile(stagedPath, rawPromptText, { encoding: "utf8", mode: 0o600 });
  return stagedPath;
}

export async function prepareAgySessionPrompt(input: PrepareAgyPromptInput): Promise<PreparedAgyPrompt> {
  const maxBytes = input.maxBytes ?? DEFAULT_AGY_PROMPT_MAX_BYTES;
  const rawPromptText = [renderBridgePromptParts(input.parts), ...input.mediaPointers].join("\n\n").trim();
  const rawBytes = utf8Bytes(rawPromptText);

  if (rawBytes <= maxBytes) {
    return { promptText: rawPromptText, stagedContextPath: null, trimmed: false };
  }

  const stagedPath = await stageFullPromptText(input.mediaDir, input.nextFileIndex, rawPromptText);
  const budgeted = buildBudgetedPrompt({
    parts: input.parts,
    mediaPointers: input.mediaPointers,
    stagedPath,
    rawBytes,
    rawLines: rawPromptText.split("\n").length,
    maxBytes
  });

  return {
    promptText: enforceHardByteLimit(budgeted, maxBytes, stagedPath),
    stagedContextPath: stagedPath,
    trimmed: true
  };
}
