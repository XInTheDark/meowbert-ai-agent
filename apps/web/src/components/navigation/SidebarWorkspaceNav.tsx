import { Fragment } from "react";
import { Folder, FolderPlus } from "lucide-react";
import { NavLink } from "react-router-dom";
import { SidebarNavItem, type NavItem } from "./SidebarNavItem";
import type { Environment, HostFolderLink } from "../../lib/types";

interface SidebarWorkspaceNavProps {
  workspaceNavItems: NavItem[];
  workspaceManageItems: NavItem[];
  recentEnvironments: Environment[];
  activeWorkspaceId: string | null;
  prefetchProject: (projectId: string) => void;
  onMobileClose: () => void;
  isCodeWorkspace?: boolean;
  codeFoldersByProjectId?: Map<string, HostFolderLink[]>;
  onOpenCodeFolder?: () => void;
  isOpeningCodeFolder?: boolean;
}

export function SidebarWorkspaceNav(props: SidebarWorkspaceNavProps) {
  const { workspaceNavItems, workspaceManageItems, recentEnvironments, activeWorkspaceId, onMobileClose } = props;
  const settingsPath = `/app/${activeWorkspaceId}/settings`;

  return (
    <div className="sidebar-navigation">
      <nav className="sidebar-nav" aria-label="Primary">
        {workspaceNavItems.map((item) => (
          <SidebarNavItem key={item.to} item={item} onNavigate={onMobileClose} />
        ))}
      </nav>

      {recentEnvironments.length > 0 || props.onOpenCodeFolder ? (
        <nav className="sidebar-nav sidebar-projects" aria-label="Projects">
          <div className="sidebar-section-header">
            <div className="sidebar-section-label">{props.isCodeWorkspace ? "Code projects" : "Projects"}</div>
            {props.onOpenCodeFolder ? (
              <button
                type="button"
                className="icon-btn sidebar-section-action"
                title="Open folder"
                aria-label="Open folder"
                disabled={props.isOpeningCodeFolder}
                onClick={props.onOpenCodeFolder}
              >
                <FolderPlus size={14} />
              </button>
            ) : null}
          </div>
          {recentEnvironments.map((project) => {
            const linkedFolders = props.codeFoldersByProjectId?.get(project.id) ?? [];
            const title = linkedFolders.length > 0
              ? `${project.name} — ${linkedFolders.map((folder) => folder.hostPath).join(", ")}`
              : project.name;
            return (
              <SidebarNavItem
                key={project.id}
                item={{
                  to: `/app/${activeWorkspaceId}/projects/${project.id}`,
                  icon: Folder,
                  label: project.name,
                  title,
                  extraClassName: "project-link",
                  onPrefetch: () => props.prefetchProject(project.id)
                }}
                onNavigate={onMobileClose}
              />
            );
          })}
        </nav>
      ) : null}

      <nav className="sidebar-nav sidebar-workspace-manage" aria-label="Workspace">
        {workspaceManageItems.map((item) => (
          <Fragment key={item.to}>
            <SidebarNavItem item={item} onNavigate={onMobileClose} />
            {item.to === settingsPath ? (
              <>
                <NavLink
                  to={`/app/${activeWorkspaceId}/memory`}
                  className={({ isActive }) => `nav-link nested-link${isActive ? " active" : ""}`}
                  onClick={onMobileClose}
                >
                  <span>Memory</span>
                </NavLink>
                <NavLink
                  to={`/app/${activeWorkspaceId}/connectors`}
                  className={({ isActive }) => `nav-link nested-link${isActive ? " active" : ""}`}
                  onClick={onMobileClose}
                >
                  <span>Connectors</span>
                </NavLink>
              </>
            ) : null}
          </Fragment>
        ))}
      </nav>
    </div>
  );
}
