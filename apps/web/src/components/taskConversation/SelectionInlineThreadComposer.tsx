import { type JSX, useEffect, useRef } from "react";
import { Send, X } from "lucide-react";
import type { SelectionComposerState } from "./useSelectionComposerState";

/** The small composer that starts a thread about the selected text. */
export function SelectionInlineThreadComposer(props: {
  composer: SelectionComposerState;
  onSubmit: () => Promise<void>;
  onClose: () => void;
}): JSX.Element {
  const { composer } = props;
  const inlineInputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inlineInputRef.current?.focus();
  }, []);

  return (
    <form
      className="selection-inline-thread-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void props.onSubmit();
      }}
    >
      <textarea
        ref={inlineInputRef}
        value={composer.inlineDraft}
        onChange={(event) => composer.setInlineDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            props.onClose();
          }
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void props.onSubmit();
          }
        }}
        placeholder="Ask in thread..."
        rows={2}
        disabled={composer.isInlineSubmitting}
      />
      <div className="selection-inline-thread-actions">
        <button
          type="button"
          className="selection-affordance-button"
          onClick={props.onClose}
          aria-label="Close thread input"
          title="Close"
          disabled={composer.isInlineSubmitting}
        >
          <X size={14} />
        </button>
        <button
          type="submit"
          className="selection-affordance-button primary"
          aria-label="Send thread"
          title="Send"
          disabled={composer.isInlineSubmitting || composer.inlineDraft.trim().length === 0}
        >
          <Send size={14} />
        </button>
      </div>
      {composer.inlineError ? <p className="selection-inline-thread-error">{composer.inlineError}</p> : null}
    </form>
  );
}
