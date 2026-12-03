import { useState, type DragEvent } from "react";
import type { TaskTreeListProps } from "./taskTreeListTypes";

export const ROOT_DROP_ID = "__task_folder_root_drop__";

export interface TaskRowDrag {
  overFolderId: string | null;
  start: (event: DragEvent<HTMLDivElement>, taskId: string) => void;
  end: () => void;
  over: (event: DragEvent<HTMLDivElement>, folderId: string | null) => void;
  leave: () => void;
  drop: (event: DragEvent<HTMLDivElement>, folderId: string | null) => void;
}

function readDraggedTaskIds(raw: string, fallbackTaskId: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.every((value) => typeof value === "string")) return parsed;
  } catch {
    // Dragged from somewhere that carries only the task id.
  }
  return [fallbackTaskId];
}

export function useTaskRowDrag(
  props: Pick<TaskTreeListProps, "isAnyTaskActionRunning" | "selectedTaskIdSet" | "onDropTasksToFolder">
): TaskRowDrag {
  const [draggingTaskId, setDraggingTaskId] = useState<string | null>(null);
  const [overFolderId, setOverFolderId] = useState<string | null>(null);

  function end(): void {
    setDraggingTaskId(null);
    setOverFolderId(null);
  }

  return {
    overFolderId,
    end,
    leave: () => setOverFolderId(null),
    start: (event, taskId) => {
      if (props.isAnyTaskActionRunning) {
        event.preventDefault();
        return;
      }
      const taskIds = props.selectedTaskIdSet.has(taskId) ? [...props.selectedTaskIdSet] : [taskId];
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", taskId);
      event.dataTransfer.setData("application/json", JSON.stringify(taskIds));
      setDraggingTaskId(taskId);
    },
    over: (event, folderId) => {
      if (!draggingTaskId) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      setOverFolderId(folderId ?? ROOT_DROP_ID);
    },
    drop: (event, folderId) => {
      event.preventDefault();
      event.stopPropagation();
      const taskId = event.dataTransfer.getData("text/plain") || draggingTaskId;
      const taskIds = taskId ? readDraggedTaskIds(event.dataTransfer.getData("application/json"), taskId) : null;
      end();
      if (taskIds) props.onDropTasksToFolder(taskIds, folderId);
    }
  };
}
