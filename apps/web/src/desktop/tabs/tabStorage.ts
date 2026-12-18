import { MAX_TABS, createTab, currentRoute, type TabSet } from "./tabModel";

// Open tabs are saved per server and workspace so they come back after a restart. Only each tab's
// current page and title are kept: history and closed tabs last for the session.

const STORAGE_KEY = "meowbert.desktopTabs.v1";
const MAX_SAVED_WORKSPACES = 20;

interface SavedTab {
  id: string;
  route: string;
  title: string | null;
}

interface SavedTabSet {
  tabs: SavedTab[];
  activeTabId: string;
  savedAt: number;
}

type SavedTabSets = Record<string, SavedTabSet>;

/** The window's local storage, or null where there is none. */
export function browserStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.localStorage ?? null : null;
  } catch {
    return null;
  }
}

export function tabSetStorageKey(serverId: string | null, workspaceId: string): string {
  return `${serverId ?? "default"}:${workspaceId}`;
}

function isSavedTab(value: unknown): value is SavedTab {
  if (!value || typeof value !== "object") return false;
  const tab = value as Record<string, unknown>;
  return typeof tab.id === "string" && typeof tab.route === "string" && tab.route.startsWith("/")
    && (tab.title === null || typeof tab.title === "string");
}

function readAll(storage: Storage): SavedTabSets {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as SavedTabSets : {};
  } catch {
    return {};
  }
}

export function loadTabSet(storage: Storage, key: string): TabSet | null {
  const saved = readAll(storage)[key];
  if (!saved || !Array.isArray(saved.tabs)) return null;
  const tabs = saved.tabs.filter(isSavedTab).slice(0, MAX_TABS).map((tab) => createTab(tab.route, tab.title, tab.id));
  if (tabs.length === 0) return null;
  const active = tabs.find((tab) => tab.id === saved.activeTabId) ?? tabs[0];
  return { tabs, activeTabId: active.id, recentTabIds: [active.id], closedTabs: [] };
}

export function saveTabSet(storage: Storage, key: string, set: TabSet, now = Date.now()): void {
  const all = readAll(storage);
  all[key] = {
    tabs: set.tabs.map((tab) => ({ id: tab.id, route: currentRoute(tab), title: tab.title })),
    activeTabId: set.activeTabId,
    savedAt: now
  };
  const kept = Object.entries(all)
    .sort(([, left], [, right]) => (right?.savedAt ?? 0) - (left?.savedAt ?? 0))
    .slice(0, MAX_SAVED_WORKSPACES);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Storage full or unavailable: tabs still work for this session.
  }
}
