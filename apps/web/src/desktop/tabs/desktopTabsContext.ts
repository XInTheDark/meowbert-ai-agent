import { createContext, useContext } from "react";
import type { TabSet } from "./tabModel";

export interface DesktopTabs {
  /** Tabs of the workspace the window shows, or null outside a workspace. */
  set: TabSet | null;
  /** The workspace `set` belongs to. */
  workspaceId: string | null;
  selectTab: (tabId: string) => void;
  /** Selects the tab at a 0-based position; -1 is the last tab. */
  selectTabAt: (position: number) => void;
  selectAdjacentTab: (offset: 1 | -1) => void;
  closeTab: (tabId: string) => void;
  newTab: () => void;
  openRoute: (route: string, options: { background: boolean }) => void;
  moveTab: (tabId: string, toIndex: number) => void;
  reopenClosedTab: () => void;
  goBack: () => void;
  goForward: () => void;
  setTabTitle: (tabId: string, title: string) => void;
}

export const DesktopTabsContext = createContext<DesktopTabs | null>(null);

/** The desktop app's tabs, or null where tabs are off (the web app). */
export function useDesktopTabs(): DesktopTabs | null {
  return useContext(DesktopTabsContext);
}

/** Tells a page which tab it is in, so it can name that tab. */
export interface TabScope {
  tabId: string;
  reportTitle: (title: string) => void;
}

export const TabScopeContext = createContext<TabScope | null>(null);
