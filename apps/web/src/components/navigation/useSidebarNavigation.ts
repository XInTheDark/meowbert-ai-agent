import { Bell, Brain, Cable, LayoutGrid, Search, Settings, Shield, Wallet } from "lucide-react";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { prefetchProject } from "../../pages/environment/projects/prefetchProject";
import type { NavItem } from "./SidebarNavItem";

export function useSidebarNavigation() {
  const { user, environments, activeWorkspaceId, activeEnvironmentId, api } = useWorkspaceApp();
  const recentEnvironments = [...environments]
    .filter((env) => env.status !== "archived")
    .sort((a, b) => Number(b.id === activeEnvironmentId) - Number(a.id === activeEnvironmentId))
    .slice(0, 6);

  function prefetchSidebarProject(projectId: string): void {
    const project = environments.find((item) => item.id === projectId);
    if (project) prefetchProject(api, activeWorkspaceId, project);
  }

  const workspaceNavItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/projects`, icon: LayoutGrid, label: "All Projects", end: true },
    { to: `/app/${activeWorkspaceId}/search`, icon: Search, label: "Search" },
    { to: `/app/${activeWorkspaceId}/notifications`, icon: Bell, label: "Notifications" }
  ];

  // Workspace-scoped destinations stay in the sidebar under Workspace, never buried in the personal account menu.
  const workspaceManageItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/memory`, icon: Brain, label: "Memory" },
    { to: `/app/${activeWorkspaceId}/connectors`, icon: Cable, label: "Connectors" },
    { to: `/app/${activeWorkspaceId}/settings`, icon: Settings, label: "Workspace Settings" }
  ];
  if (user?.is_super_admin) {
    workspaceManageItems.push({ to: `/app/${activeWorkspaceId}/admin`, icon: Shield, label: "Admin Panel" });
  }

  // Personal account destinations only.
  const accountMenuItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/subscription`, icon: Wallet, label: "Subscription" }
  ];

  return {
    recentEnvironments,
    prefetchProject: prefetchSidebarProject,
    workspaceNavItems,
    workspaceManageItems,
    accountMenuItems
  };
}
