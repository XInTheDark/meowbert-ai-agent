import { useCallback } from "react";
import type { SelectedTextQuote } from "./selectedTextQuoteUtils";
import type { AssistantTextSelection } from "./useAssistantTextSelection";
import type { SelectionComposerState } from "./useSelectionComposerState";

export interface SelectionActionCallbacks {
  onQuoteSelection?: (selectedText: SelectedTextQuote) => void;
  onAskSelectionInThread?: (selectedText: SelectedTextQuote) => void;
  onSubmitSelectionThread?: (selectedText: SelectedTextQuote, message: string) => void | Promise<void>;
}

/** What the selection menu, annotation card and inline composer do with the selected text. Each ends the selection. */
export function useSelectionActions(
  callbacks: SelectionActionCallbacks,
  selection: AssistantTextSelection,
  composer: SelectionComposerState
) {
  const { onQuoteSelection, onAskSelectionInThread, onSubmitSelectionThread } = callbacks;
  const { selectedText, dismissNativeSelection, holdSelection } = selection;
  const { inlineDraft, isInlineSubmitting, openAnnotation, runInlineSubmit } = composer;

  const handleOpenAnnotation = useCallback((): void => {
    holdSelection();
    openAnnotation();
  }, [holdSelection, openAnnotation]);

  const handleSaveAnnotation = useCallback((comment: string): void => {
    if (!selectedText) {
      return;
    }

    onQuoteSelection?.({
      text: selectedText.text,
      location: selectedText.location,
      comment
    });
    dismissNativeSelection();
  }, [dismissNativeSelection, onQuoteSelection, selectedText]);

  const handleQuoteSelection = useCallback((): void => {
    if (!selectedText) {
      return;
    }

    onQuoteSelection?.(selectedText);
    dismissNativeSelection();
  }, [dismissNativeSelection, onQuoteSelection, selectedText]);

  const handleAskSelectionInThread = useCallback((): void => {
    if (!selectedText) {
      return;
    }

    onAskSelectionInThread?.(selectedText);
    dismissNativeSelection();
  }, [dismissNativeSelection, onAskSelectionInThread, selectedText]);

  const handleInlineSubmit = useCallback(async (): Promise<void> => {
    if (!selectedText || !inlineDraft.trim() || isInlineSubmitting) {
      return;
    }

    await runInlineSubmit(async () => {
      await onSubmitSelectionThread?.(selectedText, inlineDraft);
      dismissNativeSelection();
    });
  }, [dismissNativeSelection, inlineDraft, isInlineSubmitting, onSubmitSelectionThread, runInlineSubmit, selectedText]);

  return { handleOpenAnnotation, handleSaveAnnotation, handleQuoteSelection, handleAskSelectionInThread, handleInlineSubmit };
}
