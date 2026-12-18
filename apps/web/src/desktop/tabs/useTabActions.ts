import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import type { DesktopTabs } from "./desktopTabsContext";
import {
  activateTab, activeTab, adjacentTabId, closeTab, currentRoute, moveTab, openTab, reopenClosedTab, setTabTitle,
  stepHistory, tabIdAtPosition, type TabSet
} from "./tabModel";
import { newTabRoute, workspaceIdOfRoute } from "./tabRoutes";
import type { TabsStore } from "./useTabsState";

export type TabActions = Omit<DesktopTabs, "set" | "workspaceId">;

function workspaceOf(set: TabSet): string | null {
  return workspaceIdOfRoute(currentRoute(activeTab(set)));
}

/** What the tab strip, menu commands and shortcuts can do with the current workspace's tabs. */
export function useTabActions(store: TabsStore, onTabLimit: () => void): TabActions {
  const navigate = useNavigate();
  const { latestRef, commitSet } = store;

  const currentSet = useCallback((): TabSet | null => {
    const state = latestRef.current;
    return state.currentKey ? state.sets[state.currentKey] ?? null : null;
  }, [latestRef]);

  const apply = useCallback((change: (set: TabSet) => TabSet | null): void => {
    const set = currentSet();
    const next = set ? change(set) : null;
    if (next && next !== set) commitSet(next);
  }, [commitSet, currentSet]);

  const open = useCallback((route: string, activate: boolean, placement: "afterActive" | "end"): void => {
    const set = currentSet();
    // Tabs belong to one workspace; a page elsewhere opens in place.
    if (!set || workspaceIdOfRoute(route) !== workspaceOf(set)) {
      navigate(route);
      return;
    }
    const next = openTab(set, route, { activate, placement });
    if (next) commitSet(next);
    else onTabLimit();
  }, [commitSet, currentSet, navigate, onTabLimit]);

  const step = useCallback((delta: -1 | 1): void => {
    if (!currentSet()) {
      if (delta < 0) window.history.back();
      else window.history.forward();
      return;
    }
    apply((set) => stepHistory(set, delta));
  }, [apply, currentSet]);

  return useMemo<TabActions>(() => ({
    selectTab: (tabId) => apply((set) => activateTab(set, tabId)),
    selectTabAt: (position) => apply((set) => {
      const tabId = tabIdAtPosition(set, position);
      return tabId ? activateTab(set, tabId) : null;
    }),
    selectAdjacentTab: (offset) => apply((set) => (set.tabs.length > 1 ? activateTab(set, adjacentTabId(set, offset)) : null)),
    closeTab: (tabId) => apply((set) => closeTab(set, tabId)),
    newTab: () => {
      const set = currentSet();
      const workspaceId = set ? workspaceOf(set) : null;
      if (workspaceId) open(newTabRoute(workspaceId), true, "end");
    },
    openRoute: (route, options) => open(route, !options.background, "afterActive"),
    moveTab: (tabId, toIndex) => apply((set) => moveTab(set, tabId, toIndex)),
    reopenClosedTab: () => apply(reopenClosedTab),
    goBack: () => step(-1),
    goForward: () => step(1),
    setTabTitle: (tabId, title) => apply((set) => setTabTitle(set, tabId, title))
  }), [apply, currentSet, open, step]);
}
