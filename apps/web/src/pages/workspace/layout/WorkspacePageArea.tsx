import { Suspense, useMemo } from "react";
import { Outlet } from "react-router-dom";
import { renderWorkspacePageRoutes } from "../../../app/workspaceRoutes";
import { LoadingIndicator } from "../../../components/LoadingIndicator";
import { DesktopTabHost } from "../../../desktop/tabs/DesktopTabHost";
import { useDesktopTabs } from "../../../desktop/tabs/desktopTabsContext";
import type { FlashMessage } from "../../../lib/types";

/** The workspace page: one page in the web app, or the open tabs in the desktop app. */
export function WorkspacePageArea(props: {
  workspaceId: string;
  token: string;
  setFlash: (flash: FlashMessage | null) => void;
}) {
  const tabs = useDesktopTabs();
  const { token, setFlash } = props;
  const routes = useMemo(() => renderWorkspacePageRoutes({ token, setFlash }), [setFlash, token]);

  if (tabs) return <DesktopTabHost workspaceId={props.workspaceId} routes={routes} />;
  return (
    // Pages load on demand; keep the shell while one arrives.
    <Suspense fallback={<LoadingIndicator center size={28} label="Loading…" />}>
      <Outlet />
    </Suspense>
  );
}
