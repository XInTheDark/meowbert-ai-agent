import { useLayoutEffect, useRef, type RefObject } from "react";
import type { TabSet } from "./tabModel";

/** How long a restored position keeps being put back while the page settles after its tab is shown. */
const RESTORE_WINDOW_MS = 1000;
const USER_SCROLL_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

interface PendingRestore {
  top: number;
  until: number;
}

function pageColumn(anchorRef: RefObject<HTMLElement | null>): HTMLElement | null {
  return anchorRef.current?.closest<HTMLElement>(".main-column") ?? null;
}

/**
 * Most pages scroll the shared page column, so each tab's position is remembered and put back when the
 * tab is selected again. A page shown again often refreshes and is briefly shorter, so the position is
 * held for a moment and re-applied as the page grows back, until the user scrolls. Pages with their own
 * scroll areas keep theirs while hidden.
 */
export function useTabScrollPositions(anchorRef: RefObject<HTMLElement | null>, set: TabSet | null): void {
  const activeTabId = set?.activeTabId ?? null;
  const positions = useRef(new Map<string, number>());
  const activeRef = useRef(activeTabId);
  const pendingRef = useRef<PendingRestore | null>(null);

  useLayoutEffect(() => {
    const column = pageColumn(anchorRef);
    if (!column) return;
    const remember = () => {
      const pending = pendingRef.current;
      // The page settling, not the user: keep the position being restored.
      if (pending && column.scrollTop < pending.top && performance.now() < pending.until) return;
      if (activeRef.current) positions.current.set(activeRef.current, column.scrollTop);
    };
    const userScrolls = () => { pendingRef.current = null; };
    column.addEventListener("scroll", remember, { passive: true });
    for (const type of USER_SCROLL_EVENTS) column.addEventListener(type, userScrolls, { passive: true });
    return () => {
      column.removeEventListener("scroll", remember);
      for (const type of USER_SCROLL_EVENTS) column.removeEventListener(type, userScrolls);
    };
  }, [anchorRef]);

  useLayoutEffect(() => {
    activeRef.current = activeTabId;
    pendingRef.current = null;
    const column = pageColumn(anchorRef);
    if (!column || !activeTabId) return;
    const top = positions.current.get(activeTabId) ?? 0;
    column.scrollTop = top;
    if (top <= 0) return;

    pendingRef.current = { top, until: performance.now() + RESTORE_WINDOW_MS };
    let frame = 0;
    const follow = () => {
      const pending = pendingRef.current;
      if (!pending || performance.now() > pending.until) {
        pendingRef.current = null;
        return;
      }
      if (column.scrollTop < pending.top) column.scrollTop = pending.top;
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [activeTabId, anchorRef]);

  useLayoutEffect(() => {
    if (!set) return;
    const open = new Set(set.tabs.map((tab) => tab.id));
    for (const tabId of positions.current.keys()) {
      if (!open.has(tabId)) positions.current.delete(tabId);
    }
  }, [set]);
}
