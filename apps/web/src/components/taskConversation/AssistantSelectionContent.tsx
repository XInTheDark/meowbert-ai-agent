import { type JSX, useRef } from "react";
import { createPortal } from "react-dom";
import type { TaskAssistantMessageDisplayPreferences } from "../../lib/types";
import { ConversationMessageContent } from "./ConversationMessageContent";
import type { SelectedTextQuote } from "./selectedTextQuoteUtils";
import type { SelectedTextThreadAnchor } from "./selectionTextRanges";
import { SelectionFloatingMenu } from "./SelectionFloatingMenu";
import { SelectionAnnotationCard } from "./SelectionAnnotationCard";
import { SelectionInlineThreadComposer } from "./SelectionInlineThreadComposer";
import { ThreadAnchorOverlays } from "./ThreadAnchorOverlays";
import { useSelectionAffordancePosition } from "./useSelectionAffordancePosition";
import { useAssistantTextSelection, useSelectionDocumentListeners } from "./useAssistantTextSelection";
import { useSelectionComposerState, useTypeToOpenComposer } from "./useSelectionComposerState";
import { useSelectionActions } from "./useSelectionActions";
import { useThreadAnchorRects } from "./useThreadAnchorRects";

export function AssistantSelectionContent(props: {
  content: string;
  displayPreferences: TaskAssistantMessageDisplayPreferences;
  enabled: boolean;
  onSelectionChange?: (selectedText: SelectedTextQuote | null) => void;
  onQuoteSelection?: (selectedText: SelectedTextQuote) => void;
  onAskSelectionInThread?: (selectedText: SelectedTextQuote) => void;
  onOpenSelectionThreads?: (selectedText: SelectedTextQuote) => void;
  onSubmitSelectionThread?: (selectedText: SelectedTextQuote, message: string) => void | Promise<void>;
  threadAnchors?: SelectedTextThreadAnchor[];
  forceExpanded?: boolean;
  expansionKey?: string;
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const affordanceRef = useRef<HTMLDivElement>(null);
  const composer = useSelectionComposerState();
  const selection = useAssistantTextSelection({
    containerRef,
    contentRef,
    affordanceRef,
    onSelectionChange: props.onSelectionChange,
    resetComposer: composer.resetComposer,
    clearComposerError: composer.clearError
  });
  const actions = useSelectionActions(props, selection, composer);
  const { selectedText } = selection;

  const affordanceMode = composer.isAnnotationOpen ? "annotation" : composer.isInlineComposerOpen ? "composer" : "menu";
  const affordanceStyle = useSelectionAffordancePosition({
    anchorRef: contentRef,
    affordanceRef,
    range: selection.selectedRange,
    layoutKey: `${affordanceMode}:${selectedText?.location ?? ""}:${selectedText?.text ?? ""}`
  });
  const threadAnchorRects = useThreadAnchorRects(contentRef, props.threadAnchors, {
    content: props.content,
    hideCitationMarkers: props.displayPreferences.hideCitationMarkers,
    forceExpanded: props.forceExpanded
  });
  useSelectionDocumentListeners(props.enabled, selection);
  useTypeToOpenComposer({ enabled: props.enabled, selectedText, composer, holdSelection: selection.holdSelection });

  const refreshSelection = props.enabled ? selection.refreshSelection : undefined;
  return (
    <div
      ref={containerRef}
      className="assistant-selection-content"
      onKeyUp={refreshSelection}
      onMouseUp={refreshSelection}
      onTouchEnd={refreshSelection}
    >
      <div ref={contentRef} className="assistant-selection-content-main">
        <ConversationMessageContent
          content={props.content}
          displayPreferences={props.displayPreferences}
          enableLongMessageCollapse
          forceExpanded={props.forceExpanded}
          expansionKey={props.expansionKey}
        />
        {threadAnchorRects.length > 0 ? (
          <ThreadAnchorOverlays
            rects={threadAnchorRects}
            showHighlights={props.displayPreferences.showSelectionThreadHighlights}
            onOpenSelectionThreads={props.onOpenSelectionThreads}
          />
        ) : null}
      </div>
      {props.enabled && selectedText ? createPortal(
        <div
          ref={affordanceRef}
          className={`selection-thread-affordance is-${affordanceMode}`}
          style={affordanceStyle}
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {composer.isAnnotationOpen ? (
            <SelectionAnnotationCard
              onSave={actions.handleSaveAnnotation}
              onDiscard={selection.clearSelection}
            />
          ) : composer.isInlineComposerOpen ? (
            <SelectionInlineThreadComposer
              composer={composer}
              onSubmit={actions.handleInlineSubmit}
              onClose={selection.clearSelection}
            />
          ) : (
            <SelectionFloatingMenu
              onAnnotate={actions.handleOpenAnnotation}
              onQuote={actions.handleQuoteSelection}
              onAskInThread={actions.handleAskSelectionInThread}
            />
          )}
        </div>,
        document.body
      ) : null}
    </div>
  );
}
