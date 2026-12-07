import { useCallback, useRef, useState } from "react";
import { createConversationScrollController } from "./conversationScrollController";

/**
 * The feed's scroll controller and the reader's scroll position: whether they are near the bottom,
 * where the last scroll event left them, and whether they are paging up through older messages.
 */
export function useConversationScrollState(hasNewer: boolean) {
  const hasNewerRef = useRef(false);
  hasNewerRef.current = hasNewer;
  const [scroll] = useState(() => createConversationScrollController({ canFollow: () => !hasNewerRef.current }));
  const [isNearBottom, setIsNearBottom] = useState(true);
  const lastScrollTopRef = useRef(0);
  const lastAutoFilledBeforeIndexRef = useRef<number | null>(null);
  // Set while the reader is heading up, so each older page that lands near the top fetches the next one.
  const olderChainActiveRef = useRef(false);

  const resetScrollState = useCallback(() => {
    scroll.followBottom();
    setIsNearBottom(true);
    lastScrollTopRef.current = 0;
    lastAutoFilledBeforeIndexRef.current = null;
    olderChainActiveRef.current = false;
  }, [scroll]);

  return {
    scroll,
    isNearBottom,
    setIsNearBottom,
    lastScrollTopRef,
    lastAutoFilledBeforeIndexRef,
    olderChainActiveRef,
    resetScrollState
  };
}

export type ConversationScrollState = ReturnType<typeof useConversationScrollState>;
