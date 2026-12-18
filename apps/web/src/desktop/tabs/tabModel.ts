// The desktop app's tabs for one workspace: which pages are open, each tab's own back/forward
// history, and which tabs were used recently enough to stay loaded while hidden.

export const MAX_TABS = 40;
export const MAX_HISTORY_ENTRIES = 50;
export const MAX_CLOSED_TABS = 10;
/** Tabs kept loaded at once, the selected one included. Older ones reload when selected again. */
export const MAX_LOADED_TABS = 5;

export interface DesktopTab {
  id: string;
  /** Routes this tab has shown, oldest first. */
  history: string[];
  /** The entry of `history` the tab shows now. */
  index: number;
  /** The title the page last reported for the current entry, or null to name it from its route. */
  title: string | null;
}

export interface TabSet {
  tabs: DesktopTab[];
  activeTabId: string;
  /** Tab ids selected in this session, most recent first. */
  recentTabIds: string[];
  /** Closed tabs, most recent first, so they can be reopened. */
  closedTabs: DesktopTab[];
}

export type TabNavigationKind = "push" | "replace";

export function createTab(route: string, title: string | null = null, id: string = crypto.randomUUID()): DesktopTab {
  return { id, history: [route], index: 0, title };
}

export function createTabSet(route: string): TabSet {
  const tab = createTab(route);
  return { tabs: [tab], activeTabId: tab.id, recentTabIds: [tab.id], closedTabs: [] };
}

export function currentRoute(tab: DesktopTab): string {
  return tab.history[tab.index] ?? tab.history[tab.history.length - 1] ?? "/";
}

export function activeTab(set: TabSet): DesktopTab {
  return set.tabs.find((tab) => tab.id === set.activeTabId) ?? set.tabs[0];
}

export function activateTab(set: TabSet, tabId: string): TabSet {
  if (!set.tabs.some((tab) => tab.id === tabId)) return set;
  if (set.activeTabId === tabId && set.recentTabIds[0] === tabId) return set;
  return { ...set, activeTabId: tabId, recentTabIds: [tabId, ...set.recentTabIds.filter((id) => id !== tabId)] };
}

/** Opens a tab next to the selected one, or at the end. Returns null when the tab limit is reached. */
export function openTab(
  set: TabSet,
  route: string,
  options: { activate: boolean; placement: "afterActive" | "end" }
): TabSet | null {
  if (set.tabs.length >= MAX_TABS) return null;
  const tab = createTab(route);
  const activeIndex = set.tabs.findIndex((candidate) => candidate.id === set.activeTabId);
  const insertAt = options.placement === "afterActive" && activeIndex >= 0 ? activeIndex + 1 : set.tabs.length;
  const tabs = [...set.tabs.slice(0, insertAt), tab, ...set.tabs.slice(insertAt)];
  const opened = { ...set, tabs };
  return options.activate ? activateTab(opened, tab.id) : opened;
}

/** Closes a tab and selects its right-hand neighbour, or the left one. The last tab cannot be closed. */
export function closeTab(set: TabSet, tabId: string): TabSet | null {
  const index = set.tabs.findIndex((tab) => tab.id === tabId);
  if (index < 0 || set.tabs.length <= 1) return null;
  const closed = set.tabs[index];
  const tabs = set.tabs.filter((tab) => tab.id !== tabId);
  const recentTabIds = set.recentTabIds.filter((id) => id !== tabId);
  const closedTabs = [closed, ...set.closedTabs].slice(0, MAX_CLOSED_TABS);
  const remaining = { ...set, tabs, recentTabIds, closedTabs };
  if (set.activeTabId !== tabId) return remaining;
  const neighbour = tabs[Math.min(index, tabs.length - 1)];
  return activateTab({ ...remaining, activeTabId: neighbour.id }, neighbour.id);
}

/** Brings back the most recently closed tab, with its history, and selects it. */
export function reopenClosedTab(set: TabSet): TabSet | null {
  const [closed, ...rest] = set.closedTabs;
  if (!closed || set.tabs.length >= MAX_TABS) return null;
  const activeIndex = set.tabs.findIndex((tab) => tab.id === set.activeTabId);
  const tabs = [...set.tabs.slice(0, activeIndex + 1), closed, ...set.tabs.slice(activeIndex + 1)];
  return activateTab({ ...set, tabs, closedTabs: rest }, closed.id);
}

export function moveTab(set: TabSet, tabId: string, toIndex: number): TabSet {
  const fromIndex = set.tabs.findIndex((tab) => tab.id === tabId);
  if (fromIndex < 0) return set;
  const target = Math.max(0, Math.min(toIndex, set.tabs.length - 1));
  if (target === fromIndex) return set;
  const tabs = set.tabs.filter((tab) => tab.id !== tabId);
  tabs.splice(target, 0, set.tabs[fromIndex]);
  return { ...set, tabs };
}

function updateTab(set: TabSet, tabId: string, update: (tab: DesktopTab) => DesktopTab): TabSet {
  return { ...set, tabs: set.tabs.map((tab) => (tab.id === tabId ? update(tab) : tab)) };
}

/** Records a page change inside the selected tab: a push drops its forward entries, a replace swaps the current one. */
export function recordNavigation(set: TabSet, route: string, kind: TabNavigationKind): TabSet {
  if (currentRoute(activeTab(set)) === route) return set;
  return updateTab(set, set.activeTabId, (tab) => {
    if (kind === "replace") {
      const history = [...tab.history];
      history[tab.index] = route;
      return { ...tab, history, title: null };
    }
    const history = [...tab.history.slice(0, tab.index + 1), route].slice(-MAX_HISTORY_ENTRIES);
    return { ...tab, history, index: history.length - 1, title: null };
  });
}

/** Moves the selected tab back (-1) or forward (+1) in its own history. Returns null at either end. */
export function stepHistory(set: TabSet, delta: -1 | 1): TabSet | null {
  const tab = activeTab(set);
  const index = tab.index + delta;
  if (index < 0 || index >= tab.history.length) return null;
  return updateTab(set, tab.id, (current) => ({ ...current, index, title: null }));
}

export function setTabTitle(set: TabSet, tabId: string, title: string): TabSet {
  const tab = set.tabs.find((candidate) => candidate.id === tabId);
  if (!tab || tab.title === title) return set;
  return updateTab(set, tabId, (current) => ({ ...current, title }));
}

/** The tab `offset` places from the selected one, wrapping around at either end. */
export function adjacentTabId(set: TabSet, offset: 1 | -1): string {
  const index = set.tabs.findIndex((tab) => tab.id === set.activeTabId);
  const next = (index + offset + set.tabs.length) % set.tabs.length;
  return set.tabs[next].id;
}

/** The tab at a 0-based position, where -1 means the last tab. */
export function tabIdAtPosition(set: TabSet, position: number): string | null {
  const tab = position === -1 ? set.tabs[set.tabs.length - 1] : set.tabs[position];
  return tab?.id ?? null;
}

/** Tabs to keep loaded: the selected one and the most recently selected others. */
export function loadedTabIds(set: TabSet): Set<string> {
  const ids = [set.activeTabId, ...set.recentTabIds.filter((id) => id !== set.activeTabId)];
  return new Set(ids.slice(0, MAX_LOADED_TABS));
}
