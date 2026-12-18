import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { formatSelectedTextLocation, type SelectedTextQuote } from "./selectedTextQuoteUtils";
import { isSelectionInside, resolveSelectedTextLocation } from "./selectionTextRanges";

export interface AssistantTextSelection {
  selectedText: SelectedTextQuote | null;
  selectedRange: Range | null;
  clearSelection: () => void;
  /** Reads the browser selection; text selected outside the message content clears it. */
  refreshSelection: () => void;
  handleDocumentMouseDown: (event: MouseEvent) => void;
  /** Clears the browser selection as well as this one. */
  dismissNativeSelection: () => void;
  /** Keeps the selection while focus moves into its card or composer, which collapses the browser selection. */
  holdSelection: () => void;
}

interface AssistantTextSelectionInput {
  containerRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  affordanceRef: RefObject<HTMLDivElement | null>;
  onSelectionChange?: (selectedText: SelectedTextQuote | null) => void;
  /** Resets the selection's card or composer; called whenever the selection is cleared. */
  resetComposer: () => void;
  /** Called when a new selection is made. */
  clearComposerError: () => void;
}

/** The text the user selected in an assistant message, with its range and line:column location. */
export function useAssistantTextSelection(input: AssistantTextSelectionInput): AssistantTextSelection {
  const { containerRef, contentRef, affordanceRef, onSelectionChange, resetComposer, clearComposerError } = input;
  const preserveSelectionForInlineComposerRef = useRef(false);
  const [selectedText, setSelectedText] = useState<SelectedTextQuote | null>(null);
  const [selectedRange, setSelectedRange] = useState<Range | null>(null);

  const clearSelection = useCallback((): void => {
    preserveSelectionForInlineComposerRef.current = false;
    setSelectedText(null);
    setSelectedRange(null);
    resetComposer();
    onSelectionChange?.(null);
  }, [onSelectionChange, resetComposer]);

  const refreshSelection = useCallback((): void => {
    const selection = window.getSelection();
    const container = containerRef.current;
    if (!selection || !container || selection.rangeCount === 0 || selection.isCollapsed) {
      if (preserveSelectionForInlineComposerRef.current) {
        return;
      }
      clearSelection();
      return;
    }

    const text = selection.toString().trim();
    const range = selection.getRangeAt(0);
    const content = contentRef.current;
    if (
      text.length === 0
      || !content
      || !isSelectionInside(content, range.startContainer)
      || !isSelectionInside(content, range.endContainer)
    ) {
      if (preserveSelectionForInlineComposerRef.current) {
        return;
      }
      clearSelection();
      return;
    }

    setSelectedRange(range.cloneRange());

    const nextSelection = {
      text,
      location: formatSelectedTextLocation(resolveSelectedTextLocation(content, range))
    };
    preserveSelectionForInlineComposerRef.current = false;
    setSelectedText(nextSelection);
    clearComposerError();
    onSelectionChange?.(nextSelection);
  }, [clearComposerError, clearSelection, containerRef, contentRef, onSelectionChange]);

  const handleDocumentMouseDown = useCallback((event: MouseEvent): void => {
    const container = containerRef.current;
    const affordance = affordanceRef.current;
    if (
      !container
      || (!container.contains(event.target as Node) && !affordance?.contains(event.target as Node))
    ) {
      clearSelection();
    }
  }, [affordanceRef, clearSelection, containerRef]);

  const dismissNativeSelection = useCallback((): void => {
    window.getSelection()?.removeAllRanges();
    clearSelection();
  }, [clearSelection]);

  const holdSelection = useCallback((): void => {
    preserveSelectionForInlineComposerRef.current = true;
  }, []);

  return { selectedText, selectedRange, clearSelection, refreshSelection, handleDocumentMouseDown, dismissNativeSelection, holdSelection };
}

/**
 * While a selection is shown, follows the browser selection and clears it on a click elsewhere. Turning
 * selection off clears any current selection.
 */
export function useSelectionDocumentListeners(enabled: boolean, selection: AssistantTextSelection): void {
  const { selectedText, clearSelection, refreshSelection, handleDocumentMouseDown } = selection;
  useEffect(() => {
    if (!enabled || typeof window === "undefined") {
      clearSelection();
      return;
    }

    if (!selectedText) {
      return;
    }

    document.addEventListener("selectionchange", refreshSelection);
    document.addEventListener("mousedown", handleDocumentMouseDown);
    return () => {
      document.removeEventListener("selectionchange", refreshSelection);
      document.removeEventListener("mousedown", handleDocumentMouseDown);
    };
  }, [clearSelection, handleDocumentMouseDown, enabled, refreshSelection, selectedText]);
}
