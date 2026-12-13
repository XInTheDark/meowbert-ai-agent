import { useCallback, useEffect } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { TaskConversationPageInfo } from "../../../lib/types";
import { MESSAGE_MAX_WINDOW_ITEMS, NEAR_BOTTOM_THRESHOLD_PX, SCROLL_EDGE_THRESHOLD_PX, type TaskDetailTab } from "./taskDetailConstants";
import { getNextTopbarCollapsedState } from "./taskDetailTopbarState";
import { distanceFromBottom } from "./taskDetailUtils";
import type { ConversationPageLoader } from "./useConversationPageLoader";
import type { ConversationScrollState } from "./useConversationScrollState";

/** How many screens above the reader older messages start loading, so the page lands before the top is reached. */
const OLDER_PREFETCH_VIEWPORTS = 1.5;

/** Whether the reader is close enough to the top of the loaded window to fetch the page before it. */
function isWithinOlderPrefetchDistance(feed: HTMLElement): boolean {
  const distance = Math.max(SCROLL_EDGE_THRESHOLD_PX, feed.clientHeight * OLDER_PREFETCH_VIEWPORTS);
  return feed.scrollTop <= distance;
}

interface UseConversationPagingInput {
  activeTab: TaskDetailTab;
  isMobileViewport: boolean;
  messageCount: number;
  messagePage: TaskConversationPageInfo;
  loader: ConversationPageLoader;
  scrollState: ConversationScrollState;
  setTopbarCollapsed: Dispatch<SetStateAction<boolean>>;
}

function isFeedShort(feed: HTMLElement): boolean {
  return feed.scrollHeight <= feed.clientHeight + 1;
}

/** Fills a feed too short to scroll with older pages until it overflows or runs out of room. */
function useAutoFillOlderPages(input: UseConversationPagingInput): void {
  const { activeTab, loader, messageCount, messagePage, scrollState } = input;
  const { isConversationBootstrapping, isConversationPageLoading, loadConversationPage } = loader;
  const { lastAutoFilledBeforeIndexRef, scroll } = scrollState;
  const chatFeedRef = scroll.feedRef;

  useEffect(() => {
    if (activeTab !== "conversation" || isConversationBootstrapping || isConversationPageLoading) {
      return;
    }

    const feed = chatFeedRef.current;
    if (!feed || feed.clientHeight === 0) {
      return;
    }

    const checkAndFillOlder = () => {
      if (
        messagePage.has_older
        && !messagePage.has_newer
        && messageCount < MESSAGE_MAX_WINDOW_ITEMS
        && feed.clientHeight > 0
        && isFeedShort(feed)
        && lastAutoFilledBeforeIndexRef.current !== messagePage.start_index
      ) {
        lastAutoFilledBeforeIndexRef.current = messagePage.start_index;
        void loadConversationPage({
          direction: "older",
          beforeIndex: messagePage.start_index
        });
      }
    };

    checkAndFillOlder();

    if (typeof ResizeObserver === "function") {
      const resizeObserver = new ResizeObserver(() => {
        checkAndFillOlder();
      });
      resizeObserver.observe(feed);
      return () => resizeObserver.disconnect();
    }
  }, [
    isConversationBootstrapping,
    isConversationPageLoading,
    loadConversationPage,
    messagePage.has_newer,
    messagePage.has_older,
    messagePage.start_index,
    messageCount,
    activeTab
  ]);
}

/** Loading older and newer pages as the reader scrolls, wheels or returns to the bottom. */
export function useConversationPaging(input: UseConversationPagingInput) {
  const { activeTab, isMobileViewport, loader, messagePage, scrollState, setTopbarCollapsed } = input;
  const { isConversationBootstrapping, isConversationPageLoading, loadConversationPage, loadedActiveLeafMessageIdRef, pageLoadInFlightRef } = loader;
  const { lastScrollTopRef, olderChainActiveRef, scroll, setIsNearBottom } = scrollState;
  const chatFeedRef = scroll.feedRef;

  useAutoFillOlderPages(input);

  const loadOlderMessages = useCallback(() => {
    if (!messagePage.has_older || pageLoadInFlightRef.current) {
      return;
    }
    scroll.holdPosition();
    olderChainActiveRef.current = true;
    void loadConversationPage({
      direction: "older",
      beforeIndex: messagePage.start_index
    });
  }, [loadConversationPage, messagePage.has_older, messagePage.start_index, scroll]);

  // A page of collapsed tool calls can add almost no height, so keep fetching while the reader is still near the top.
  useEffect(() => {
    if (
      !olderChainActiveRef.current
      || activeTab !== "conversation"
      || isConversationBootstrapping
      || isConversationPageLoading
      || !messagePage.has_older
    ) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      const feed = chatFeedRef.current;
      if (!feed || feed.clientHeight === 0 || scroll.isJumpPending() || !isWithinOlderPrefetchDistance(feed)) {
        return;
      }
      loadOlderMessages();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [
    isConversationBootstrapping,
    isConversationPageLoading,
    loadOlderMessages,
    messagePage.has_older,
    activeTab,
    scroll
  ]);

  const loadNewerMessages = useCallback(() => {
    void loadConversationPage({
      direction: "newer",
      afterIndex: Math.max(0, messagePage.end_index - 1)
    });
  }, [loadConversationPage, messagePage.end_index]);

  const handleConversationScroll = useCallback(() => {
    const feed = chatFeedRef.current;
    if (!feed) {
      return;
    }

    const currentScrollTop = feed.scrollTop;
    const previousScrollTop = lastScrollTopRef.current;
    lastScrollTopRef.current = currentScrollTop;

    const nearBottom = distanceFromBottom(feed) <= NEAR_BOTTOM_THRESHOLD_PX;
    setIsNearBottom(nearBottom && !messagePage.has_newer);

    // Following new output or restoring the reading position is not the reader scrolling.
    if (scroll.isProgrammaticScroll()) {
      return;
    }

    if (isMobileViewport && activeTab === "conversation") {
      setTopbarCollapsed((current) => getNextTopbarCollapsedState({
        currentScrollTop,
        previousScrollTop,
        wasCollapsed: current
      }));
    }

    if (scroll.isJumpPending() || isConversationBootstrapping || isConversationPageLoading) {
      return;
    }

    const isScrollingDown = currentScrollTop > previousScrollTop;
    const isScrollingUp = currentScrollTop < previousScrollTop;
    const nearTop = isWithinOlderPrefetchDistance(feed);

    if (isScrollingDown) {
      olderChainActiveRef.current = false;
      if (nearBottom && messagePage.has_newer) {
        loadNewerMessages();
      }
      return;
    }

    if (nearTop && (isScrollingUp || !nearBottom)) {
      loadOlderMessages();
    }
  }, [
    isConversationBootstrapping,
    isConversationPageLoading,
    loadNewerMessages,
    loadOlderMessages,
    messagePage.has_newer,
    activeTab,
    isMobileViewport,
    scroll
  ]);

  const handleConversationWheel = useCallback((event: React.WheelEvent<HTMLDivElement>) => {
    const feed = chatFeedRef.current;
    if (!feed || isConversationBootstrapping || isConversationPageLoading) {
      return;
    }

    if (event.deltaY < 0) {
      if (isWithinOlderPrefetchDistance(feed) || isFeedShort(feed)) {
        loadOlderMessages();
      }
      return;
    }

    if (event.deltaY > 0) {
      olderChainActiveRef.current = false;
      const nearBottom = distanceFromBottom(feed) <= NEAR_BOTTOM_THRESHOLD_PX;
      if ((nearBottom || isFeedShort(feed)) && messagePage.has_newer) {
        loadNewerMessages();
      }
    }
  }, [
    isConversationBootstrapping,
    isConversationPageLoading,
    loadNewerMessages,
    loadOlderMessages,
    messagePage.has_newer
  ]);

  const scrollToBottom = useCallback(() => {
    olderChainActiveRef.current = false;
    scroll.followBottom();
    setIsNearBottom(true);
    if (messagePage.has_newer && !pageLoadInFlightRef.current) {
      void loadConversationPage({
        activeLeafMessageId: loadedActiveLeafMessageIdRef.current,
        showBootstrap: false,
        resetContentCache: false
      });
    }
  }, [loadConversationPage, messagePage.has_newer, scroll]);

  return {
    loadOlderMessages,
    handleConversationScroll,
    handleConversationWheel,
    scrollToBottom
  };
}
