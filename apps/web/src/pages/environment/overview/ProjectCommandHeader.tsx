import type { Ref } from "react";
import { MoreHorizontal, Plus, RotateCw, Terminal } from "lucide-react";
import { MenuSheet } from "../../../components/mobile/MenuSheet";
import { badgeClass } from "../../../lib/utils";
import { DropdownDivider, DropdownItem } from "./ProjectOverviewDropdown";
import type { ProjectTaskListSectionProps } from "./ProjectTaskListSections";

const LIST_MENU_ID = "__list_actions__";

interface ProjectCommandHeaderProps extends ProjectTaskListSectionProps {
  activePersistentShellCount: number;
  menuRef: Ref<HTMLDivElement>;
}

function TaskListMenu({ browser, menuRef }: Pick<ProjectCommandHeaderProps, "browser" | "menuRef">) {
  const { taskList, actions } = browser;
  const open = actions.openMenuId === LIST_MENU_ID;
  const busy = actions.activeTaskActionId !== null;
  const hasTasks = taskList.tasks.length > 0 || taskList.page > 1 || taskList.pagination.hasNextPage;
  return (
    <div className="task-actions-menu-trigger" ref={open ? menuRef : null}>
      <button
        type="button"
        className="btn ghost icon-btn"
        onClick={() => actions.setOpenMenuId(open ? null : LIST_MENU_ID)}
        disabled={busy}
        title="More"
        aria-label="Task list actions"
        aria-expanded={open}
      >
        <MoreHorizontal size={16} />
      </button>
      {open ? (
        <MenuSheet label="Task list" onClose={() => actions.setOpenMenuId(null)}>
          <div className="task-actions-dropdown">
            <DropdownItem onClick={() => { actions.setOpenMenuId(null); void actions.handleCreateFolder(null); }} disabled={busy}>
              New folder
            </DropdownItem>
            <DropdownDivider />
            <DropdownItem onClick={() => void actions.handleCancelAllTasks()} disabled={!hasTasks || busy} danger>
              Cancel all active tasks
            </DropdownItem>
            {taskList.scopeFilter === "trashed" ? (
              <DropdownItem onClick={() => void actions.handleEmptyTrash()} disabled={!hasTasks || busy} danger>
                Empty trash
              </DropdownItem>
            ) : null}
          </div>
        </MenuSheet>
      ) : null}
    </div>
  );
}

export function ProjectCommandHeader(props: ProjectCommandHeaderProps) {
  const { project, activePersistentShellCount } = props;
  const { activeWorkspaceId, navigate, taskList, actions } = props.browser;
  return (
    <div className="project-command-header">
      <div className="project-command-title">
        <h2>Tasks</h2>
        {project.status !== "active" ? <span className={badgeClass(project.status)}>{project.status}</span> : null}
      </div>
      <div className="workbench-actions">
        {activePersistentShellCount > 0 ? (
          <button
            className="btn ghost persistent-shells-button"
            onClick={() => navigate(`/app/${activeWorkspaceId}/projects/${project.id}/shells`)}
            title="View active background shells"
          >
            <Terminal size={15} />
            <span>{activePersistentShellCount} active shell{activePersistentShellCount === 1 ? "" : "s"}</span>
          </button>
        ) : null}
        <button
          className="btn ghost icon-btn"
          onClick={() => taskList.setRefreshNonce((value) => value + 1)}
          disabled={taskList.isLoading || actions.activeTaskActionId !== null}
          title="Refresh"
          aria-label="Refresh tasks"
        >
          <RotateCw size={15} />
        </button>
        <TaskListMenu browser={props.browser} menuRef={props.menuRef} />
        <button className="btn primary" onClick={() => navigate(`/app/${activeWorkspaceId}/projects/${project.id}/tasks/new`)}>
          <Plus size={15} /> New Task
        </button>
      </div>
    </div>
  );
}
