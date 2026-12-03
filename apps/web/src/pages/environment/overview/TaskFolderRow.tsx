import type { CSSProperties } from "react";
import { ChevronDown, ChevronRight, Folder, FolderOpen } from "lucide-react";
import { ExplorerCell, ExplorerRow } from "../../../components/explorer/ExplorerTable";
import type { TaskFolderSummary } from "../../../lib/types";
import { DropdownDivider, DropdownItem } from "./ProjectOverviewDropdown";
import { TaskActionsMenu } from "./TaskActionsMenu";
import type { TaskTreeListProps } from "./taskTreeListTypes";
import type { TaskRowDrag } from "./useTaskRowDrag";

interface TaskFolderRowProps {
  folder: TaskFolderSummary;
  depth: number;
  taskCount: number;
  childFolderCount: number;
  list: TaskTreeListProps;
  drag: TaskRowDrag;
}

function describeFolderContents(taskCount: number, childFolderCount: number): string {
  const tasks = `${taskCount} ${taskCount === 1 ? "task" : "tasks"}`;
  return childFolderCount > 0 ? `${tasks}, ${childFolderCount} ${childFolderCount === 1 ? "folder" : "folders"}` : tasks;
}

function FolderMenu({ folder, list: props }: Pick<TaskFolderRowProps, "folder" | "list">) {
  return (
    <>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onCreateSubfolder(folder); }}>
        New subfolder
      </DropdownItem>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onRenameFolder(folder); }}>
        Rename
      </DropdownItem>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onMoveFolder(folder); }}>
        Move folder
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onDeleteFolder(folder); }} danger>
        Delete folder
      </DropdownItem>
    </>
  );
}

export function TaskFolderRow({ folder, depth, taskCount, childFolderCount, list, drag }: TaskFolderRowProps) {
  const menuId = `folder:${folder.id}`;
  const isOpen = list.filtered || !list.collapsedFolderIds.has(folder.id);
  const isMenuOpen = list.openMenuId === menuId;
  return (
    <ExplorerRow
      className={`task-folder-row ${drag.overFolderId === folder.id ? "is-drag-over" : ""} ${isMenuOpen ? "menu-open" : ""}`}
      style={{ "--task-tree-depth": depth } as CSSProperties}
      title={folder.name}
      onDragOver={(event) => drag.over(event, folder.id)}
      onDragLeave={drag.leave}
      onDrop={(event) => drag.drop(event, folder.id)}
    >
      <ExplorerCell className="task-folder-toggle-cell" align="center">
        <button
          type="button"
          className="btn ghost icon-btn task-folder-toggle"
          onClick={() => list.onToggleFolderCollapsed(folder.id)}
          aria-label={isOpen ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
          aria-expanded={isOpen}
        >
          {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>
      </ExplorerCell>
      <ExplorerCell className="task-folder-main">
        {isOpen ? <FolderOpen size={16} /> : <Folder size={16} />}
        <span className="task-folder-name">{folder.name}</span>
        <span className="task-folder-count muted-text">{describeFolderContents(taskCount, childFolderCount)}</span>
      </ExplorerCell>
      <ExplorerCell className="task-actions-cell task-folder-actions-cell" align="right">
        <TaskActionsMenu
          open={isMenuOpen}
          onToggle={() => list.onOpenMenuChange(isMenuOpen ? null : menuId)}
          title="Folder actions"
        >
          {isMenuOpen ? <FolderMenu folder={folder} list={list} /> : null}
        </TaskActionsMenu>
      </ExplorerCell>
    </ExplorerRow>
  );
}
