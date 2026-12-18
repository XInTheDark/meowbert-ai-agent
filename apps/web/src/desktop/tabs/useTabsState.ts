import { startTransition, useCallback, useLayoutEffect, useRef, useState, type MutableRefObject } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { activeTab, currentRoute, type TabSet } from "./tabModel";
import { EMPTY_TABS_STATE, syncTabsWithLocation, type TabsState } from "./tabLocationSync";
import { routeOf } from "./tabRoutes";
import { browserStorage, loadTabSet } from "./tabStorage";

export interface TabsStore {
  state: TabsState;
  /** The newest tab state, ahead of `state` while a tab change is still rendering. */
  latestRef: MutableRefObject<TabsState>;
  /** Replaces the current workspace's tabs and shows the selected tab's page. */
  commitSet: (next: TabSet) => void;
}

interface LocationRefs {
  /** The route the router shows, or is about to show after a tab change. */
  route: MutableRefObject<string>;
  /** Routes the tabs navigated to themselves and that the router has not reported back yet. */
  pending: MutableRefObject<string[]>;
}

const MAX_PENDING_ROUTES = 10;

function readSavedTabSet(key: string): TabSet | null {
  const storage = browserStorage();
  return storage ? loadTabSet(storage, key) : null;
}

// Router updates arrive in a transition. Following them from a layout effect means the window never
// paints a frame where the page area and the navigation around it disagree about the location.
function useFollowLocation(
  enabled: boolean,
  serverId: string | null,
  latestRef: MutableRefObject<TabsState>,
  setState: (state: TabsState) => void,
  refs: LocationRefs
): void {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();

  useLayoutEffect(() => {
    const route = routeOf(location);
    // A tab change already holds the state this location belongs to; a later one may still be arriving.
    const pendingIndex = enabled ? refs.pending.current.indexOf(route) : -1;
    if (pendingIndex >= 0) {
      refs.pending.current = refs.pending.current.slice(pendingIndex + 1);
      refs.route.current = refs.pending.current.at(-1) ?? route;
      return;
    }
    refs.route.current = route;
    if (!enabled) return;
    const result = syncTabsWithLocation({ state: latestRef.current, route, navigationType, serverId, loadSaved: readSavedTabSet });
    if (result.state !== latestRef.current) {
      latestRef.current = result.state;
      setState(result.state);
    }
    if (result.redirectTo) navigate(result.redirectTo, { replace: true });
  }, [enabled, latestRef, location, navigate, navigationType, refs, serverId, setState]);
}

/** Holds every visited workspace's tabs and keeps the selected tab in step with the router. */
export function useTabsState(enabled: boolean, serverId: string | null): TabsStore {
  const [state, setState] = useState<TabsState>(EMPTY_TABS_STATE);
  const latestRef = useRef(state);
  const routeRef = useRef("");
  const pendingRef = useRef<string[]>([]);
  const [refs] = useState<LocationRefs>(() => ({ route: routeRef, pending: pendingRef }));
  const navigate = useNavigate();
  useFollowLocation(enabled, serverId, latestRef, setState, refs);

  const commitSet = useCallback((next: TabSet) => {
    const current = latestRef.current;
    if (!current.currentKey || current.sets[current.currentKey] === next) return;
    const nextState = { ...current, sets: { ...current.sets, [current.currentKey]: next } };
    latestRef.current = nextState;
    const route = currentRoute(activeTab(next));
    const needsNavigation = route !== routeRef.current;
    if (needsNavigation) {
      routeRef.current = route;
      pendingRef.current = [...pendingRef.current, route].slice(-MAX_PENDING_ROUTES);
    }
    // One transition carries both the tab change and the location change, so they render together.
    startTransition(() => {
      setState(nextState);
      if (needsNavigation) navigate(route, { replace: true });
    });
  }, [navigate]);

  return { state, latestRef, commitSet };
}
