import type { CSSProperties } from "react";
import { Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { ExplorerCell, ExplorerCheckbox, ExplorerRow } from "../../../components/explorer/ExplorerTable";
import { TaskSearchPreview } from "../../../components/search/TaskSearchPreview";
import { TaskStatusBadge } from "../../../components/tasks/TaskStatusBadge";
import type { TaskSummary } from "../../../lib/types";
import { badgeClass, formatDateTime, formatRelative, formatTaskTypeLabel } from "../../../lib/utils";
import { TaskActionsMenu } from "./TaskActionsMenu";
import { TaskRowMenu } from "./TaskRowMenu";
import type { TaskTreeListProps } from "./taskTreeListTypes";
import type { TaskRowDrag } from "./useTaskRowDrag";

interface TaskRowProps {
  task: TaskSummary;
  depth: number;
  list: TaskTreeListProps;
  drag: TaskRowDrag;
}

function taskTitle(task: TaskSummary): string {
  return task.title || "Untitled Task";
}

function TaskRowMain({ task, list }: Pick<TaskRowProps, "task" | "list">) {
  return (
    <ExplorerCell className="task-main-col">
      <div className="task-title-row">
        <Link
          to={list.getTaskHref(task)}
          draggable={false}
          onPointerEnter={() => list.onPrefetchTask(task)}
          onFocus={() => list.onPrefetchTask(task)}
          className="task-title"
        >
          {taskTitle(task)}
        </Link>
        {task.task_type && task.task_type !== "standard" ? (
          <span className="badge muted task-type-pill">{formatTaskTypeLabel(task.task_type)}</span>
        ) : null}
        {task.is_publicly_shared ? <span className="badge muted task-type-pill">public</span> : null}
        {task.schedule_state ? (
          <span className={`${badgeClass(task.schedule_state)} task-type-pill`}>{task.schedule_state}</span>
        ) : null}
      </div>
      <TaskSearchPreview preview={task.searchPreview} />
      {list.forkingTaskId === task.id ? (
        <span className="task-forking-status" role="status" aria-live="polite">
          <Loader2 className="spin" size={13} />
          Forking task...
        </span>
      ) : null}
      {task.schedule_next_run_at ? (
        <span className="task-next-run muted-text">Next run {formatRelative(task.schedule_next_run_at)}</span>
      ) : null}
    </ExplorerCell>
  );
}

export function TaskRow({ task, depth, list, drag }: TaskRowProps) {
  const isMenuOpen = list.openMenuId === task.id;
  const isSelected = list.selectedTaskIdSet.has(task.id);
  const stateClasses = [
    task.trashed_at ? "trashed" : "",
    isMenuOpen ? "menu-open" : "",
    isSelected ? "is-selected" : "",
    list.activeTaskId === task.id ? "is-active" : ""
  ].filter(Boolean).join(" ");
  return (
    <ExplorerRow
      className={`task-item task-tree-task-item ${stateClasses}`}
      style={{ "--task-tree-depth": depth } as CSSProperties}
      title={taskTitle(task)}
      draggable={!list.isAnyTaskActionRunning}
      onDragStart={(event) => drag.start(event, task.id)}
      onDragEnd={drag.end}
      onDragOver={(event) => drag.over(event, task.folder_id ?? null)}
      onDragLeave={drag.leave}
      onDrop={(event) => drag.drop(event, task.folder_id ?? null)}
    >
      <ExplorerCell className="task-select-cell" align="center">
        <ExplorerCheckbox
          checked={isSelected}
          onChange={(checked) => list.onToggleTaskSelection(task.id, checked)}
          disabled={list.isAnyTaskActionRunning}
          ariaLabel={`Select task ${taskTitle(task)}`}
        />
      </ExplorerCell>
      <TaskRowMain task={task} list={list} />
      <ExplorerCell className="task-status-cell-wrapper">
        <TaskStatusBadge
          status={task.status === "queued" && task.waiting_for_lanes === true ? "waiting_for_lanes" : task.status}
          className="task-status-cell"
        />
      </ExplorerCell>
      <time className="task-updated-cell muted-text" dateTime={task.updated_at} title={formatDateTime(task.updated_at)}>
        {formatRelative(task.updated_at)}
      </time>
      <time className="task-created-cell muted-text" dateTime={task.created_at} title={formatDateTime(task.created_at)}>
        {formatRelative(task.created_at)}
      </time>
      <ExplorerCell className="task-actions-cell" align="right">
        <TaskActionsMenu
          open={isMenuOpen}
          onToggle={() => list.onOpenMenuChange(isMenuOpen ? null : task.id)}
          disabled={list.isAnyTaskActionRunning}
          title="Actions"
        >
          {isMenuOpen ? <TaskRowMenu task={task} list={list} /> : null}
        </TaskActionsMenu>
      </ExplorerCell>
    </ExplorerRow>
  );
}
