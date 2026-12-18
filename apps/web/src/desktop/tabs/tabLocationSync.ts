import { activateTab, activeTab, createTabSet, currentRoute, recordNavigation, type TabSet } from "./tabModel";
import { workspaceIdOfRoute } from "./tabRoutes";
import { tabSetStorageKey } from "./tabStorage";

export interface TabsState {
  /** Tab sets of the workspaces visited this session, by storage key. */
  sets: Record<string, TabSet>;
  /** The key of the workspace the window shows, or null outside a workspace. */
  currentKey: string | null;
}

export type RouterNavigationType = "POP" | "PUSH" | "REPLACE";

export interface LocationSyncResult {
  state: TabsState;
  /** A route to switch to, replacing the current one, when the saved tabs should be shown instead. */
  redirectTo: string | null;
}

export const EMPTY_TABS_STATE: TabsState = { sets: {}, currentKey: null };

function withSet(state: TabsState, key: string, set: TabSet): TabsState {
  return { sets: { ...state.sets, [key]: set }, currentKey: key };
}

// The first visit to a workspace in a session brings back its saved tabs. A redirect (the app
// opening on its home page) shows the saved selected tab; any other page opens in that tab.
function hydrate(saved: TabSet | null, route: string, navigationType: RouterNavigationType): { set: TabSet; redirectTo: string | null } {
  if (!saved) return { set: createTabSet(route), redirectTo: null };
  const match = saved.tabs.find((tab) => currentRoute(tab) === route);
  if (match) return { set: activateTab(saved, match.id), redirectTo: null };
  if (navigationType === "REPLACE") return { set: saved, redirectTo: currentRoute(activeTab(saved)) };
  return { set: recordNavigation(saved, route, "push"), redirectTo: null };
}

/** Folds a router location change into the tabs: page changes land in the selected tab. */
export function syncTabsWithLocation(input: {
  state: TabsState;
  route: string;
  navigationType: RouterNavigationType;
  serverId: string | null;
  loadSaved: (key: string) => TabSet | null;
}): LocationSyncResult {
  const { state, route, navigationType } = input;
  const workspaceId = workspaceIdOfRoute(route);
  if (!workspaceId) {
    return { state: state.currentKey === null ? state : { ...state, currentKey: null }, redirectTo: null };
  }

  const key = tabSetStorageKey(input.serverId, workspaceId);
  const existing = state.sets[key];
  if (!existing) {
    const { set, redirectTo } = hydrate(input.loadSaved(key), route, navigationType);
    return { state: withSet(state, key, set), redirectTo };
  }

  const next = recordNavigation(existing, route, navigationType === "PUSH" ? "push" : "replace");
  if (next === existing && state.currentKey === key) return { state, redirectTo: null };
  return { state: withSet(state, key, next), redirectTo: null };
}
