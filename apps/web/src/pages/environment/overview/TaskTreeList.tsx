import { useMemo } from "react";
import {
  ExplorerBody,
  ExplorerCell,
  ExplorerCheckbox,
  ExplorerHeader,
  ExplorerTable
} from "../../../components/explorer/ExplorerTable";
import { TaskFolderRow } from "./TaskFolderRow";
import { TaskRow } from "./TaskRow";
import { buildTaskTreeRows } from "./taskFolderTree";
import type { TaskTreeListProps } from "./taskTreeListTypes";
import { ROOT_DROP_ID, useTaskRowDrag } from "./useTaskRowDrag";

function TaskListHeader(props: TaskTreeListProps) {
  const selectedOnPage = props.tasks.filter((task) => props.selectedTaskIdSet.has(task.id)).length;
  const allSelected = props.tasks.length > 0 && selectedOnPage === props.tasks.length;
  return (
    <ExplorerHeader className="task-list-header">
      <ExplorerCell align="center">
        <ExplorerCheckbox
          checked={allSelected}
          indeterminate={selectedOnPage > 0 && !allSelected}
          disabled={props.tasks.length === 0 || props.isAnyTaskActionRunning}
          ariaLabel="Select all tasks on this page"
          onChange={props.onToggleSelectAll}
        />
      </ExplorerCell>
      <ExplorerCell>Task</ExplorerCell>
      <ExplorerCell className="task-status-header-cell">Status</ExplorerCell>
      <ExplorerCell>Updated</ExplorerCell>
      <ExplorerCell>Created</ExplorerCell>
      <ExplorerCell />
    </ExplorerHeader>
  );
}

export function TaskTreeList(props: TaskTreeListProps) {
  const drag = useTaskRowDrag(props);
  const rows = useMemo(() => buildTaskTreeRows({
    folders: props.folders,
    tasks: props.tasks,
    collapsedFolderIds: props.collapsedFolderIds,
    filtered: props.filtered,
    folderFilter: props.folderFilter,
    folderViewMode: props.folderViewMode,
    sortBy: props.sortBy,
    sortDir: props.sortDir
  }), [props.collapsedFolderIds, props.filtered, props.folderFilter, props.folderViewMode, props.folders, props.sortBy, props.sortDir, props.tasks]);

  return (
    <ExplorerTable
      className={`task-list-container task-tree-container ${drag.overFolderId === ROOT_DROP_ID ? "is-drag-over-root" : ""}`}
      columns={props.gridColumns}
      onDragOver={(event) => drag.over(event, null)}
      onDrop={(event) => drag.drop(event, null)}
    >
      <TaskListHeader {...props} />
      <ExplorerBody className="task-list-body">
        {rows.length === 0 ? (
          <div className="task-list-empty">
            {props.folderFilter === "all" ? "No tasks match the current filters." : "No tasks in this folder."}
          </div>
        ) : null}
        {rows.map((row) => row.kind === "folder" ? (
          <TaskFolderRow
            key={`folder-${row.folder.id}`}
            folder={row.folder}
            depth={row.depth}
            taskCount={row.taskCount}
            childFolderCount={row.childFolderCount}
            list={props}
            drag={drag}
          />
        ) : (
          <TaskRow key={row.task.id} task={row.task} depth={row.depth} list={props} drag={drag} />
        ))}
      </ExplorerBody>
    </ExplorerTable>
  );
}
