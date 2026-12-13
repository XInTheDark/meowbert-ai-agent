import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { preloadCodeHighlighter } from "./components/taskConversation/useHighlightedCode";

// Every page past the workspace shell loads on demand, so the first load only downloads what it
// shows. Once the app is idle only the core workspace/task routes and code highlighter warm up in
// the background; admin, desktop, public, and math/HTML kits stay strictly on-demand.
const corePreloadLoaders: Array<() => Promise<unknown>> = [];

function lazyPage<M extends Record<K, ComponentType<any>>, K extends keyof M>(
  load: () => Promise<M>,
  name: K,
  options?: { preloadOnIdle?: boolean }
): LazyExoticComponent<M[K]> {
  if (options?.preloadOnIdle) {
    corePreloadLoaders.push(load);
  }
  return lazy(async () => ({ default: (await load())[name] }));
}

export function preloadDeferredModules(): void {
  const run = () => {
    for (const load of corePreloadLoaders) void load().catch(() => undefined);
    void preloadCodeHighlighter().catch(() => undefined);
  };
  if (typeof window.requestIdleCallback === "function") window.requestIdleCallback(run, { timeout: 4_000 });
  else window.setTimeout(run, 2_000);
}

export const ProjectEntryPage = lazyPage(() => import("./pages/environment/ProjectEntryPage"), "ProjectEntryPage", { preloadOnIdle: true });
export const EnvironmentOverviewPage = lazyPage(() => import("./pages/environment/EnvironmentOverviewPage"), "EnvironmentOverviewPage", { preloadOnIdle: true });
export const TaskComposerPage = lazyPage(() => import("./pages/task/TaskComposerPage"), "TaskComposerPage", { preloadOnIdle: true });
export const TaskDetailPage = lazyPage(() => import("./pages/task/TaskDetailPage"), "TaskDetailPage", { preloadOnIdle: true });
export const EnvironmentIndexPage = lazyPage(() => import("./pages/environment/EnvironmentIndexPage"), "EnvironmentIndexPage");
export const EnvironmentSettingsPage = lazyPage(() => import("./pages/environment/EnvironmentSettingsPage"), "EnvironmentSettingsPage");
export const EnvironmentFilesPage = lazyPage(() => import("./pages/environment/EnvironmentFilesPage"), "EnvironmentFilesPage");
export const ProjectContextPage = lazyPage(() => import("./pages/environment/ProjectContextPage"), "ProjectContextPage");
export const CanvasPage = lazyPage(() => import("./pages/canvas/CanvasPage"), "CanvasPage");
export const ProjectCanvasPage = lazyPage(() => import("./pages/environment/ProjectCanvasPage"), "ProjectCanvasPage");
export const ProjectCanvasesPage = lazyPage(() => import("./pages/environment/ProjectCanvasesPage"), "ProjectCanvasesPage");
export const ProjectMapPage = lazyPage(() => import("./pages/environment/ProjectMapPage"), "ProjectMapPage");
export const ProjectPersistentShellsPage = lazyPage(() => import("./pages/environment/ProjectPersistentShellsPage"), "ProjectPersistentShellsPage");
export const WorkspaceFilesPage = lazyPage(() => import("./pages/workspace/WorkspaceFilesPage"), "WorkspaceFilesPage");
export const WorkspaceMemoryPage = lazyPage(() => import("./pages/workspace/WorkspaceMemoryPage"), "WorkspaceMemoryPage");
export const WorkspaceGlobalSearchPage = lazyPage(() => import("./pages/workspace/WorkspaceGlobalSearchPage"), "WorkspaceGlobalSearchPage");
export const WorkspaceSettingsPage = lazyPage(() => import("./pages/workspace/WorkspaceSettingsPage"), "WorkspaceSettingsPage");
export const WorkspaceConnectorsPage = lazyPage(() => import("./pages/workspace/WorkspaceConnectorsPage"), "WorkspaceConnectorsPage");
export const WorkspaceNotificationsPage = lazyPage(() => import("./pages/workspace/WorkspaceNotificationsPage"), "WorkspaceNotificationsPage");
export const WorkspaceManagePage = lazyPage(() => import("./pages/workspace/WorkspaceManagePage"), "WorkspaceManagePage");
export const AdminSettingsPage = lazyPage(() => import("./pages/admin/AdminSettingsPage"), "AdminSettingsPage");
export const SubscriptionPage = lazyPage(() => import("./pages/user/SubscriptionPage"), "SubscriptionPage");
export const UserPreferencesPage = lazyPage(() => import("./pages/user/UserPreferencesPage"), "UserPreferencesPage");
export const ChangelogPage = lazyPage(() => import("./pages/public/ChangelogPage"), "ChangelogPage");
export const AnnouncementsPage = lazyPage(() => import("./pages/public/AnnouncementsPage"), "AnnouncementsPage");
export const PublicTaskPage = lazyPage(() => import("./pages/task/PublicTaskPage"), "PublicTaskPage");
export const ServerProfilesPage = lazyPage(() => import("./pages/desktop/ServerProfilesPage"), "ServerProfilesPage");
export const DesktopPreferencesPage = lazyPage(() => import("./pages/desktop/DesktopPreferencesPage"), "DesktopPreferencesPage");
export const QuickAgentPage = lazyPage(() => import("./pages/desktop/QuickAgentPage"), "QuickAgentPage");
