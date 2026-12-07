import { useCallback, useEffect, useState } from "react";
import type { SelectedTextQuote } from "./selectedTextQuoteUtils";

export interface SelectionComposerState {
  inlineDraft: string;
  setInlineDraft: (draft: string) => void;
  isAnnotationOpen: boolean;
  isInlineComposerOpen: boolean;
  isInlineSubmitting: boolean;
  inlineError: string | null;
  openAnnotation: () => void;
  /** Opens the inline thread composer with its draft started from the given text. */
  openComposer: (initialDraft: string) => void;
  clearError: () => void;
  /** Closes the annotation card and the composer and drops the draft. */
  resetComposer: () => void;
  /** Runs a submit while flagging the composer busy; a thrown error is shown in the composer. */
  runInlineSubmit: (submit: () => Promise<void>) => Promise<void>;
}

/** The card or composer that opens next to a text selection, and the draft typed into it. */
export function useSelectionComposerState(): SelectionComposerState {
  const [inlineDraft, setInlineDraft] = useState("");
  const [isAnnotationOpen, setIsAnnotationOpen] = useState(false);
  const [isInlineComposerOpen, setIsInlineComposerOpen] = useState(false);
  const [isInlineSubmitting, setIsInlineSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);

  const openAnnotation = useCallback(() => setIsAnnotationOpen(true), []);
  const clearError = useCallback(() => setInlineError(null), []);
  const openComposer = useCallback((initialDraft: string) => {
    setInlineDraft(initialDraft);
    setIsInlineComposerOpen(true);
    setInlineError(null);
  }, []);
  const resetComposer = useCallback(() => {
    setInlineDraft("");
    setIsAnnotationOpen(false);
    setIsInlineComposerOpen(false);
    setInlineError(null);
  }, []);
  const runInlineSubmit = useCallback(async (submit: () => Promise<void>) => {
    setIsInlineSubmitting(true);
    setInlineError(null);
    try {
      await submit();
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsInlineSubmitting(false);
    }
  }, []);

  return {
    inlineDraft,
    setInlineDraft,
    isAnnotationOpen,
    isInlineComposerOpen,
    isInlineSubmitting,
    inlineError,
    openAnnotation,
    openComposer,
    clearError,
    resetComposer,
    runInlineSubmit
  };
}

/**
 * While a selection shows its menu, typing a printable key opens the inline thread composer with that key
 * as the first character of the draft.
 */
export function useTypeToOpenComposer(input: {
  enabled: boolean;
  selectedText: SelectedTextQuote | null;
  composer: SelectionComposerState;
  holdSelection: () => void;
}): void {
  const { enabled, selectedText, holdSelection } = input;
  const { isInlineComposerOpen, isAnnotationOpen, openComposer } = input.composer;
  useEffect(() => {
    if (!enabled || !selectedText || isInlineComposerOpen || isAnnotationOpen) {
      return;
    }

    function handleDocumentKeyDown(event: KeyboardEvent): void {
      if (
        event.defaultPrevented
        || event.metaKey
        || event.ctrlKey
        || event.altKey
      ) {
        return;
      }

      if (event.key.length !== 1) {
        return;
      }

      event.preventDefault();
      holdSelection();
      openComposer(event.key);
    }

    document.addEventListener("keydown", handleDocumentKeyDown);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown);
  }, [isAnnotationOpen, isInlineComposerOpen, enabled, selectedText, holdSelection, openComposer]);
}
