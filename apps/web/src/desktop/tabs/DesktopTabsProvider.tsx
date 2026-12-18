import { useEffect, useMemo, type ReactNode } from "react";
import type { PlatformAdapter } from "../platform";
import { DesktopTabsContext, type DesktopTabs } from "./desktopTabsContext";
import { activeTab, currentRoute } from "./tabModel";
import type { TabsState } from "./tabLocationSync";
import { workspaceIdOfRoute } from "./tabRoutes";
import { browserStorage, saveTabSet } from "./tabStorage";
import { useDesktopTabCommands } from "./useDesktopTabCommands";
import { useTabActions } from "./useTabActions";
import { useTabsState } from "./useTabsState";

// Saves the current workspace's tabs and tells the desktop app how many are open, which decides
// whether Close Tab closes a tab or the window.
function useTabsPersistence(enabled: boolean, state: TabsState, platform: PlatformAdapter): void {
  const key = state.currentKey;
  const set = key ? state.sets[key] ?? null : null;
  useEffect(() => {
    const storage = browserStorage();
    if (enabled && key && set && storage) saveTabSet(storage, key, set);
  }, [enabled, key, set]);

  const count = set?.tabs.length ?? 0;
  useEffect(() => {
    if (enabled) platform.reportTabsState({ count });
  }, [count, enabled, platform]);
}

/** Gives the desktop app's main window tabs. Tabs stay off when `enabled` is false (the web app). */
export function DesktopTabsProvider(props: {
  enabled: boolean;
  serverId: string | null;
  platform: PlatformAdapter;
  onTabLimit: () => void;
  children: ReactNode;
}) {
  const store = useTabsState(props.enabled, props.serverId);
  const actions = useTabActions(store, props.onTabLimit);
  useTabsPersistence(props.enabled, store.state, props.platform);

  const { state } = store;
  const set = state.currentKey ? state.sets[state.currentKey] ?? null : null;
  const tabs = useMemo<DesktopTabs | null>(() => {
    if (!props.enabled) return null;
    return { ...actions, set, workspaceId: set ? workspaceIdOfRoute(currentRoute(activeTab(set))) : null };
  }, [actions, props.enabled, set]);
  useDesktopTabCommands(tabs, props.platform);

  return <DesktopTabsContext.Provider value={tabs}>{props.children}</DesktopTabsContext.Provider>;
}
