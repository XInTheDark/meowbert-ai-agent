import { Bell, Brain, Cable, LayoutGrid, Search, Settings, Shield, Wallet } from "lucide-react";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { prefetchProject } from "../../pages/environment/projects/prefetchProject";
import type { NavItem } from "./SidebarNavItem";

export function useSidebarNavigation() {
  const { user, environments, activeWorkspaceId, activeEnvironmentId, api } = useWorkspaceApp();
  const recentEnvironments = [...environments].sort((a, b) =>
    Number(b.id === activeEnvironmentId) - Number(a.id === activeEnvironmentId)
  ).slice(0, 6);
  function prefetchSidebarProject(projectId: string): void {
    const project = environments.find((item) => item.id === projectId);
    if (project) prefetchProject(api, activeWorkspaceId, project);
  }

  const workspaceNavItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/projects`, icon: LayoutGrid, label: "All Projects", end: true },
    { to: `/app/${activeWorkspaceId}/search`, icon: Search, label: "Search" },
    { to: `/app/${activeWorkspaceId}/notifications`, icon: Bell, label: "Notifications" }
  ];

  // Workspace and account destinations live in the account menu so the sidebar stays about work.
  const workspaceMenuItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/settings`, icon: Settings, label: "Workspace Settings" },
    { to: `/app/${activeWorkspaceId}/connectors`, icon: Cable, label: "Connectors" },
    { to: `/app/${activeWorkspaceId}/memory`, icon: Brain, label: "Memory" }
  ];
  const accountMenuItems: NavItem[] = [
    { to: `/app/${activeWorkspaceId}/subscription`, icon: Wallet, label: "Subscription" }
  ];
  if (user?.is_super_admin) {
    accountMenuItems.push({ to: `/app/${activeWorkspaceId}/admin`, icon: Shield, label: "Admin Panel" });
  }

  return { recentEnvironments, prefetchProject: prefetchSidebarProject, workspaceNavItems, workspaceMenuItems, accountMenuItems };
}
