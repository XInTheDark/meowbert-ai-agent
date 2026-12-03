import type { Ref } from "react";
import { MoreHorizontal, X } from "lucide-react";
import { MenuSheet } from "../../../components/mobile/MenuSheet";
import { DropdownDivider, DropdownItem } from "./ProjectOverviewDropdown";
import type { ProjectTaskListSectionProps } from "./ProjectTaskListSections";

export const SELECTION_MENU_ID = "__selection_actions__";

function SelectionMenu({ browser }: Pick<ProjectTaskListSectionProps, "browser">) {
  const { taskList, actions } = browser;
  const busy = actions.activeTaskActionId !== null;
  return (
    <div className="task-actions-dropdown">
      <DropdownItem onClick={() => void actions.handleSetSelectedTasksTrashed(false)} disabled={busy}>
        Restore
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem onClick={() => void actions.handleCancelSelectedTasks()} disabled={busy} danger>
        Cancel tasks
      </DropdownItem>
      {taskList.scopeFilter === "trashed" ? (
        <DropdownItem onClick={() => void actions.handleDeleteSelectedTasksPermanently()} disabled={busy} danger>
          Delete permanently
        </DropdownItem>
      ) : null}
    </div>
  );
}

// Appears only while tasks are selected, so the list has no controls that cannot be used yet.
export function TaskSelectionBar({ browser, menuRef }: Pick<ProjectTaskListSectionProps, "browser"> & { menuRef: Ref<HTMLDivElement> }) {
  const { taskList, actions } = browser;
  const count = actions.selectedTaskIds.length;
  if (count === 0) return null;
  const busy = actions.activeTaskActionId !== null;
  const menuOpen = actions.openMenuId === SELECTION_MENU_ID;
  const selectedIds = new Set(actions.selectedTaskIds);
  const allSelected = taskList.tasks.every((task) => selectedIds.has(task.id));
  return (
    <div className="task-selection-bar" role="toolbar" aria-label="Selected tasks">
      <button
        type="button"
        className="icon-btn"
        onClick={() => actions.setSelectedTaskIds([])}
        disabled={busy}
        title="Clear selection"
        aria-label="Clear selection"
      >
        <X size={15} />
      </button>
      <strong>{count} selected</strong>
      {allSelected ? null : (
        <button type="button" className="btn ghost" onClick={() => actions.toggleSelectAllVisible(true)} disabled={busy}>
          Select page
        </button>
      )}
      <div className="task-selection-actions">
        <button
          type="button"
          className="btn ghost"
          onClick={() => actions.setMoveTarget({ kind: "tasks", taskIds: [...actions.selectedTaskIds] })}
          disabled={busy}
        >
          Move
        </button>
        <button type="button" className="btn ghost" onClick={() => void actions.handleSetSelectedTasksTrashed(true)} disabled={busy}>
          Trash
        </button>
        <div className="task-actions-menu-trigger" ref={menuOpen ? menuRef : null}>
          <button
            type="button"
            className="btn ghost icon-btn"
            onClick={() => actions.setOpenMenuId(menuOpen ? null : SELECTION_MENU_ID)}
            disabled={busy}
            title="More actions"
            aria-label="More actions for selected tasks"
            aria-expanded={menuOpen}
          >
            <MoreHorizontal size={16} />
          </button>
          {menuOpen ? (
            <MenuSheet label="Selected tasks" onClose={() => actions.setOpenMenuId(null)}>
              <SelectionMenu browser={browser} />
            </MenuSheet>
          ) : null}
        </div>
      </div>
    </div>
  );
}
