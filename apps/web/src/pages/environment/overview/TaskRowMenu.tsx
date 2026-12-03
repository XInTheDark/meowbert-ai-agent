import type { TaskSummary } from "../../../lib/types";
import { DropdownDivider, DropdownItem, DropdownLinkItem } from "./ProjectOverviewDropdown";
import type { TaskTreeListProps } from "./taskTreeListTypes";

export function TaskRowMenu({ task, list: props }: { task: TaskSummary; list: TaskTreeListProps }) {
  const isBusy = props.activeTaskActionId === task.id;
  return (
    <>
      <DropdownLinkItem to={props.getTaskHref(task)} onClick={() => props.onOpenMenuChange(null)}>
        Open
      </DropdownLinkItem>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onOpenTaskFiles(task); }}>
        View Files
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onShareTask(task); }} disabled={isBusy}>
        Copy Public Link
      </DropdownItem>
      {task.is_publicly_shared ? (
        <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onUnshareTask(task); }} disabled={isBusy} danger>
          Disable Public Link
        </DropdownItem>
      ) : null}
      <DropdownDivider />
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onRenameTask(task); }}>
        Rename
      </DropdownItem>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onMoveTask(task); }} disabled={isBusy}>
        Move to folder
      </DropdownItem>
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onForkTask(task); }} disabled={isBusy}>
        Fork
      </DropdownItem>
      <DropdownItem
        onClick={() => { props.onOpenMenuChange(null); props.onCancelTask(task); }}
        disabled={isBusy || (task.status !== "running" && task.status !== "starting" && task.status !== "queued")}
        danger
      >
        Cancel
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onToggleTrashTask(task); }} disabled={isBusy} danger={!task.trashed_at}>
        {task.trashed_at ? "Restore" : "Trash"}
      </DropdownItem>
      {task.trashed_at ? (
        <DropdownItem onClick={() => { props.onOpenMenuChange(null); props.onPermanentDeleteTask(task); }} disabled={isBusy} danger>
          Delete Permanently
        </DropdownItem>
      ) : null}
    </>
  );
}
