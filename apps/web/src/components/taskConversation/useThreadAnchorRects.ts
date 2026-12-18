import { useLayoutEffect, useState, type RefObject } from "react";
import { buildThreadAnchorRects, type SelectedTextThreadAnchor, type ThreadAnchorRect } from "./selectionTextRanges";

/**
 * Where each selected-text thread's quote sits in the rendered message, measured again whenever the
 * rendered text can move: new content, hidden citation markers, or expanding the message.
 */
export function useThreadAnchorRects(
  contentRef: RefObject<HTMLDivElement | null>,
  threadAnchors: SelectedTextThreadAnchor[] | undefined,
  layout: { content: string; hideCitationMarkers: boolean | undefined; forceExpanded: boolean | undefined }
): ThreadAnchorRect[] {
  const [threadAnchorRects, setThreadAnchorRects] = useState<ThreadAnchorRect[]>([]);

  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!content) {
      setThreadAnchorRects([]);
      return;
    }

    setThreadAnchorRects(buildThreadAnchorRects(content, threadAnchors ?? []));
  }, [contentRef, layout.content, layout.hideCitationMarkers, layout.forceExpanded, threadAnchors]);

  return threadAnchorRects;
}
