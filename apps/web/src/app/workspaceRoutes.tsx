import { Navigate, Route, useLocation } from "react-router-dom";
import type { FlashMessage } from "../lib/types";
import {
  AdminSettingsPage, EnvironmentFilesPage, EnvironmentIndexPage, EnvironmentOverviewPage, EnvironmentSettingsPage,
  ProjectCanvasPage, ProjectCanvasesPage, ProjectContextPage, ProjectEntryPage, ProjectMapPage, ProjectPersistentShellsPage,
  SubscriptionPage, TaskComposerPage, TaskDetailPage, UserPreferencesPage, WorkspaceConnectorsPage, WorkspaceFilesPage,
  WorkspaceGlobalSearchPage, WorkspaceManagePage, WorkspaceMemoryPage, WorkspaceNotificationsPage, WorkspaceSettingsPage
} from "../lazyPages";

function LegacyEnvironmentRouteRedirect() {
  const location = useLocation();
  return <Navigate replace to={{ pathname: location.pathname.replace("/environments", "/projects"), search: location.search, hash: location.hash }} />;
}

/**
 * The pages inside a workspace, relative to `/app/:workspaceId`. The web app renders them in the
 * workspace layout's outlet; the desktop app renders them once per tab.
 */
export function renderWorkspacePageRoutes(props: { token: string; setFlash: (flash: FlashMessage | null) => void }) {
  return (
    <>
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
      <Route path="manage" element={<WorkspaceManagePage token={props.token} setFlash={props.setFlash} />} />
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
    </>
  );
}
