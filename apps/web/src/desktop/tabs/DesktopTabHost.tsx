import { Activity, useCallback, useRef, type ReactNode } from "react";
import { useLatestValueRef } from "../../hooks/useLatestValueRef";
import { useDesktopTabs } from "./desktopTabsContext";
import { DesktopTabPage } from "./DesktopTabPage";
import { loadedTabIds } from "./tabModel";
import { useTabScrollPositions } from "./useTabScrollPositions";

/**
 * Renders the workspace's recently used tabs. The selected one is visible; the others stay loaded
 * but hidden, with their effects (live streams, timers, key listeners) stopped until shown again.
 */
export function DesktopTabHost(props: { workspaceId: string; routes: ReactNode }) {
  const tabs = useDesktopTabs();
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const latestTabs = useLatestValueRef(tabs);
  // Stable, so hidden tabs are not re-rendered just because the tabs changed.
  const reportTitle = useCallback((tabId: string, title: string) => latestTabs.current?.setTabTitle(tabId, title), [latestTabs]);
  // Tabs from another workspace are still showing for a moment after switching workspace.
  const set = tabs?.workspaceId === props.workspaceId ? tabs.set : null;
  useTabScrollPositions(anchorRef, set);
  const loaded = set ? loadedTabIds(set) : null;

  return (
    <>
      <span ref={anchorRef} hidden />
      {set && loaded && set.tabs.filter((tab) => loaded.has(tab.id)).map((tab) => (
        <Activity key={tab.id} mode={tab.id === set.activeTabId ? "visible" : "hidden"}>
          <DesktopTabPage tab={tab} routes={props.routes} onTitle={reportTitle} />
        </Activity>
      ))}
    </>
  );
}
