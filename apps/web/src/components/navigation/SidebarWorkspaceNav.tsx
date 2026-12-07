import { Folder } from "lucide-react";
import { SidebarNavItem, type NavItem } from "./SidebarNavItem";
import type { Environment } from "../../lib/types";

interface SidebarWorkspaceNavProps {
  workspaceNavItems: NavItem[];
  recentEnvironments: Environment[];
  activeWorkspaceId: string | null;
  prefetchProject: (projectId: string) => void;
  onMobileClose: () => void;
}

export function SidebarWorkspaceNav(props: SidebarWorkspaceNavProps) {
  const { workspaceNavItems, recentEnvironments, activeWorkspaceId, onMobileClose } = props;
  return (
    <div className="sidebar-navigation">
      <nav className="sidebar-nav" aria-label="Workspace">
        {workspaceNavItems.map((item) => (
          <SidebarNavItem key={item.to} item={item} onNavigate={onMobileClose} />
        ))}
      </nav>
      {recentEnvironments.length > 0 ? (
        <nav className="sidebar-nav sidebar-projects" aria-label="Projects">
          <div className="sidebar-section-label">Projects</div>
          {recentEnvironments.map((project) => (
            <SidebarNavItem key={project.id} item={{
              to: `/app/${activeWorkspaceId}/projects/${project.id}`,
              icon: Folder, label: project.name,
              extraClassName: "project-link",
              onPrefetch: () => props.prefetchProject(project.id)
            }} onNavigate={onMobileClose} />
          ))}
        </nav>
      ) : null}
    </div>
  );
}
