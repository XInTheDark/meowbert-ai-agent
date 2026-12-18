import { Suspense, memo, useContext, useMemo, type ReactNode } from "react";
import { Route, Routes, UNSAFE_RouteContext } from "react-router-dom";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { WorkspaceContext } from "../../contexts/WorkspaceContext";
import { TabScopeContext, type TabScope } from "./desktopTabsContext";
import { currentRoute, type DesktopTab } from "./tabModel";
import { locationOfRoute, projectIdOfRoute } from "./tabRoutes";

// Each tab matches its own route from the top, so a hidden tab never picks up the parameters of the
// page on screen.
const TOP_LEVEL_ROUTE_CONTEXT = { outlet: null, matches: [], isDataRoute: false };

/** One tab's page: the workspace routes (relative to `/app/:workspaceId`), rendered at the tab's own location. */
export const DesktopTabPage = memo(function DesktopTabPage(props: {
  tab: DesktopTab;
  routes: ReactNode;
  onTitle: (tabId: string, title: string) => void;
}) {
  const { tab, onTitle } = props;
  const route = currentRoute(tab);
  const location = useMemo(() => ({ ...locationOfRoute(route), state: null, key: `${tab.index}:${route}` }), [route, tab.index]);
  const projectId = projectIdOfRoute(route);
  const workspace = useContext(WorkspaceContext);
  const tabWorkspace = useMemo(
    () => (workspace ? { ...workspace, activeProjectId: projectId, activeEnvironmentId: projectId } : null),
    [projectId, workspace]
  );
  const scope = useMemo<TabScope>(() => ({ tabId: tab.id, reportTitle: (title) => onTitle(tab.id, title) }), [onTitle, tab.id]);

  return (
    <TabScopeContext.Provider value={scope}>
      <WorkspaceContext.Provider value={tabWorkspace}>
        <UNSAFE_RouteContext.Provider value={TOP_LEVEL_ROUTE_CONTEXT}>
          <Suspense fallback={<LoadingIndicator center size={28} label="Loading…" />}>
            <Routes location={location}>
              <Route path="/app/:workspaceId">{props.routes}</Route>
            </Routes>
          </Suspense>
        </UNSAFE_RouteContext.Provider>
      </WorkspaceContext.Provider>
    </TabScopeContext.Provider>
  );
});
