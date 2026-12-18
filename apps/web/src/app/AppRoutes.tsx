import { type JSX, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { LoadingScreen } from "../components/LoadingScreen";
import type { FlashMessage, ThemeMode } from "../lib/types";
import { AuthPage } from "../pages/auth/AuthPage";
import { AuthedHomeRedirect } from "../pages/home/AuthedHomeRedirect";
import { WorkspaceLayout } from "../pages/workspace/WorkspaceLayout";
import { SignedInRedirect, SignInRedirect } from "./signInReturn";
import {
  AdminSettingsPage, AnnouncementsPage, CanvasPage, ChangelogPage, DesktopPreferencesPage, EnvironmentFilesPage,
  EnvironmentIndexPage, EnvironmentOverviewPage, EnvironmentSettingsPage, ProjectCanvasPage, ProjectCanvasesPage,
  ProjectContextPage, ProjectEntryPage, ProjectMapPage, ProjectPersistentShellsPage, PublicTaskPage, QuickAgentPage,
  ServerProfilesPage, SubscriptionPage, TaskComposerPage, TaskDetailPage, UserPreferencesPage, WorkspaceConnectorsPage,
  WorkspaceFilesPage, WorkspaceGlobalSearchPage, WorkspaceManagePage, WorkspaceMemoryPage, WorkspaceNotificationsPage,
  WorkspaceSettingsPage
} from "../lazyPages";

export interface AppRoutesProps {
  token: string | null;
  serverBaseUrl: string | null;
  requiresServerSelection: boolean;
  isRuntimeRefreshing: boolean;
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  setFlash: (flash: FlashMessage | null) => void;
  onToken: (token: string) => void;
  onLogout: () => void;
  onSessionExpired: () => void;
}

function LegacyEnvironmentRouteRedirect() {
  const location = useLocation();
  return <Navigate replace to={{ pathname: location.pathname.replace("/environments", "/projects"), search: location.search, hash: location.hash }} />;
}

export function AppRoutes(props: AppRoutesProps) {
  const { token } = props;
  const guard = (element: JSX.Element): JSX.Element => (props.requiresServerSelection ? <Navigate to="/servers" replace /> : element);
  const signedIn = (element: JSX.Element): JSX.Element => guard(token ? element : <SignInRedirect />);
  const home = <AuthedHomeRedirect token={token ?? ""} onTokenInvalid={props.onSessionExpired} />;

  return (
    <Suspense fallback={<LoadingScreen label="Loading..." />}>
      <Routes>
        <Route path="/servers" element={<ServerProfilesPage />} />
        <Route path="/desktop/preferences" element={<DesktopPreferencesPage />} />
        <Route path="/desktop/quick-agent" element={<QuickAgentPage key={`${props.serverBaseUrl ?? ""}:${token ?? ""}`} token={token}
          requiresServerSelection={props.requiresServerSelection} isRuntimeRefreshing={props.isRuntimeRefreshing} />} />
        <Route path="/changelog" element={guard(<ChangelogPage themeMode={props.themeMode} setThemeMode={props.setThemeMode} />)} />
        <Route path="/announcements" element={guard(<AnnouncementsPage themeMode={props.themeMode} setThemeMode={props.setThemeMode} />)} />
        <Route path="/share/tasks/:shareId" element={guard(<PublicTaskPage token={token} />)} />
        <Route path="/share/tasks/:shareId/canvas" element={guard(<CanvasPage kind="public" token={token} />)} />
        <Route path="/canvas/tasks/:taskId" element={signedIn(<CanvasPage kind="task" token={token ?? ""} />)} />
        <Route path="/canvas/projects/:projectId/canvases/:canvasId" element={signedIn(<CanvasPage kind="project" token={token ?? ""} />)} />
        <Route path="/" element={signedIn(home)} />
        <Route path="/auth" element={guard(token ? <SignedInRedirect home={home} /> : <AuthPage onToken={props.onToken} setFlash={props.setFlash} />)} />
        <Route path="/app" element={signedIn(home)} />
        <Route path="/app/:workspaceId/*" element={signedIn(
          <WorkspaceLayout token={token ?? ""} onLogout={props.onLogout} onSessionExpired={props.onSessionExpired} onReplaceSessionToken={props.onToken}
            themeMode={props.themeMode} setThemeMode={props.setThemeMode} setFlash={props.setFlash} />
        )}>
          <Route index element={<Navigate to="projects" replace />} />
          <Route path="projects" element={<EnvironmentIndexPage />} />
          <Route path="environments/*" element={<LegacyEnvironmentRouteRedirect />} />
          <Route path="search" element={<WorkspaceGlobalSearchPage />} />
          <Route path="files" element={<WorkspaceFilesPage />} />
          <Route path="memory" element={<WorkspaceMemoryPage />} />
          <Route path="settings" element={<WorkspaceSettingsPage />} />
          <Route path="preferences" element={<UserPreferencesPage />} />
          <Route path="notifications" element={<WorkspaceNotificationsPage />} />
          <Route path="subscription" element={<SubscriptionPage />} />
          <Route path="connectors" element={<WorkspaceConnectorsPage />} />
          <Route path="admin" element={<AdminSettingsPage />} />
          <Route path="manage" element={<WorkspaceManagePage token={token ?? ""} setFlash={props.setFlash} />} />
          <Route path="projects/:projectId" element={<ProjectEntryPage />} />
          <Route path="projects/:projectId/tasks" element={<EnvironmentOverviewPage />} />
          <Route path="projects/:projectId/overview" element={<Navigate to=".." relative="path" replace />} />
          <Route path="projects/:projectId/settings" element={<EnvironmentSettingsPage />} />
          <Route path="projects/:projectId/files" element={<EnvironmentFilesPage />} />
          <Route path="projects/:projectId/context" element={<ProjectContextPage />} />
          <Route path="projects/:projectId/map" element={<ProjectMapPage />} />
          <Route path="projects/:projectId/canvases" element={<ProjectCanvasesPage />} />
          <Route path="projects/:projectId/canvases/:canvasId" element={<ProjectCanvasPage />} />
          <Route path="projects/:projectId/shells" element={<ProjectPersistentShellsPage />} />
          <Route path="projects/:projectId/tasks/new" element={<TaskComposerPage />} />
          <Route path="projects/:projectId/tasks/:taskId" element={<TaskDetailPage />} />
          <Route path="projects/:projectId/shell" element={<Navigate to=".." relative="path" replace />} />
        </Route>
        <Route path="*" element={<Navigate to={props.requiresServerSelection ? "/servers" : token ? "/app" : "/"} replace />} />
      </Routes>
    </Suspense>
  );
}
