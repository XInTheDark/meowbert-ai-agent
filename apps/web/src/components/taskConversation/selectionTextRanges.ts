// Maps between DOM text ranges in rendered message content and the "line:column" locations stored on
// selected-text quotes and threads.
import type { CSSProperties } from "react";
import type { TaskThreadSummary } from "../../lib/types";
import type { SelectedTextLocation, SelectedTextQuote } from "./selectedTextQuoteUtils";

export interface SelectedTextThreadAnchor extends SelectedTextQuote {
  threads: TaskThreadSummary[];
}

export interface ThreadAnchorRect {
  key: string;
  quote: SelectedTextQuote;
  threads: TaskThreadSummary[];
  style: CSSProperties;
}

const LOCATION_PATTERN = /^line (\d+):(\d+) to line (\d+):(\d+)$/;

export function isSelectionInside(root: HTMLElement, node: Node | null): boolean {
  if (!node) {
    return false;
  }

  return root.contains(node.nodeType === Node.ELEMENT_NODE ? node : node.parentNode);
}

function resolveTextOffset(container: HTMLElement, node: Node, offset: number): number | null {
  const range = document.createRange();
  try {
    range.selectNodeContents(container);
    range.setEnd(node, offset);
    return range.toString().length;
  } catch {
    return null;
  } finally {
    range.detach();
  }
}

function isThreadAnchorMatch(anchor: SelectedTextThreadAnchor): boolean {
  return anchor.text.trim().length > 0 && anchor.threads.length > 0;
}

function parseSelectedTextLocation(location: string | null): SelectedTextLocation | null {
  if (!location) {
    return null;
  }

  const match = LOCATION_PATTERN.exec(location);
  if (!match) {
    return null;
  }

  return {
    startLine: Number(match[1]),
    startColumn: Number(match[2]),
    endLine: Number(match[3]),
    endColumn: Number(match[4])
  };
}

function resolveOffsetFromLineColumn(text: string, line: number, column: number): number {
  const lines = text.split(/\r?\n/);
  const lineIndex = Math.max(0, Math.min(line - 1, lines.length - 1));
  let offset = 0;
  for (let index = 0; index < lineIndex; index += 1) {
    offset += (lines[index]?.length ?? 0) + 1;
  }

  return offset + Math.max(0, Math.min(column - 1, lines[lineIndex]?.length ?? 0));
}

function resolveTextNodePosition(root: HTMLElement, targetOffset: number): { node: Text; offset: number } | null {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let remaining = Math.max(0, targetOffset);
  let current = walker.nextNode();

  while (current) {
    const textNode = current as Text;
    const length = textNode.data.length;
    if (remaining <= length) {
      return {
        node: textNode,
        offset: remaining
      };
    }

    remaining -= length;
    current = walker.nextNode();
  }

  return null;
}

function resolveRangeFromOffsets(root: HTMLElement, startOffset: number, endOffset: number): Range | null {
  const start = resolveTextNodePosition(root, startOffset);
  const end = resolveTextNodePosition(root, endOffset);
  if (!start || !end) {
    return null;
  }

  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

function resolveAnchorRange(root: HTMLElement, anchor: SelectedTextThreadAnchor): Range | null {
  const fullText = root.innerText || root.textContent || "";
  const location = parseSelectedTextLocation(anchor.location);
  if (location) {
    return resolveRangeFromOffsets(
      root,
      resolveOffsetFromLineColumn(fullText, location.startLine, location.startColumn),
      resolveOffsetFromLineColumn(fullText, location.endLine, location.endColumn)
    );
  }

  const textIndex = fullText.indexOf(anchor.text.trim());
  if (textIndex < 0) {
    return null;
  }

  return resolveRangeFromOffsets(root, textIndex, textIndex + anchor.text.trim().length);
}

export function buildThreadAnchorRects(
  root: HTMLElement,
  anchors: SelectedTextThreadAnchor[]
): ThreadAnchorRect[] {
  const rootRect = root.getBoundingClientRect();
  const nextRects: ThreadAnchorRect[] = [];

  anchors.filter(isThreadAnchorMatch).forEach((anchor, anchorIndex) => {
    const range = resolveAnchorRange(root, anchor);
    if (!range) {
      return;
    }

    Array.from(range.getClientRects()).forEach((rect, rectIndex) => {
      if (rect.width < 1 || rect.height < 1) {
        return;
      }

      nextRects.push({
        key: `${anchor.location ?? anchor.text}:${anchorIndex}:${rectIndex}`,
        quote: {
          text: anchor.text,
          location: anchor.location
        },
        threads: anchor.threads,
        style: {
          left: `${rect.left - rootRect.left}px`,
          top: `${rect.top - rootRect.top}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`
        }
      });
    });

    range.detach();
  });

  return nextRects;
}

function resolveLineColumn(text: string, offset: number): { line: number; column: number } {
  const beforeOffset = text.slice(0, offset);
  const lines = beforeOffset.split(/\r?\n/);

  return {
    line: lines.length,
    column: (lines[lines.length - 1]?.length ?? 0) + 1
  };
}

export function resolveSelectedTextLocation(container: HTMLElement, range: Range): SelectedTextLocation | null {
  const fullText = container.innerText || container.textContent || "";
  const startOffset = resolveTextOffset(container, range.startContainer, range.startOffset);
  const endOffset = resolveTextOffset(container, range.endContainer, range.endOffset);
  if (startOffset === null || endOffset === null) {
    return null;
  }

  const start = resolveLineColumn(fullText, Math.max(0, Math.min(startOffset, fullText.length)));
  const end = resolveLineColumn(fullText, Math.max(0, Math.min(endOffset, fullText.length)));

  return {
    startLine: start.line,
    startColumn: start.column,
    endLine: end.line,
    endColumn: end.column
  };
}
