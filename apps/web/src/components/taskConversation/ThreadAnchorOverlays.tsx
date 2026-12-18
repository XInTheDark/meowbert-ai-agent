import type { JSX } from "react";
import type { SelectedTextQuote } from "./selectedTextQuoteUtils";
import type { ThreadAnchorRect } from "./selectionTextRanges";

/** Highlights over quoted text that has threads; clicking one opens those threads. Hidden highlights stay inert. */
export function ThreadAnchorOverlays(props: {
  rects: ThreadAnchorRect[];
  showHighlights: boolean | undefined;
  onOpenSelectionThreads?: (selectedText: SelectedTextQuote) => void;
}): JSX.Element {
  return (
    <div className="assistant-thread-anchor-overlays" aria-hidden={false}>
      {props.rects.map((rect) => (
        <button
          key={rect.key}
          type="button"
          className={`assistant-thread-anchor${props.showHighlights ? "" : " is-hidden"}`}
          style={rect.style}
          data-thread-anchor-text={rect.quote.text.trim()}
          data-thread-anchor-location={rect.quote.location ?? undefined}
          onClick={props.showHighlights
            ? () => props.onOpenSelectionThreads?.(rect.quote)
            : undefined}
          aria-hidden={!props.showHighlights}
          tabIndex={props.showHighlights ? 0 : -1}
          aria-label={`Open ${rect.threads.length} selected text thread${rect.threads.length === 1 ? "" : "s"}`}
          title={`Open ${rect.threads.length} selected text thread${rect.threads.length === 1 ? "" : "s"}`}
        />
      ))}
    </div>
  );
}
