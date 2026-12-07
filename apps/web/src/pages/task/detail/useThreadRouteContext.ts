import { useMemo } from "react";
import type { TaskDetail } from "../../../lib/types";
import { buildTaskRoutePath, resolveTaskRouteContext } from "../../../task/taskRouteContext";

/** The workspace and project a thread task belongs to, and its standalone task page link. */
export function useThreadRouteContext(input: {
  activeWorkspaceId: string | null;
  activeEnvironmentId: string | null;
  taskId: string;
  taskDetail: TaskDetail | null;
}) {
  const { activeEnvironmentId, activeWorkspaceId, taskDetail, taskId } = input;
  const taskRouteContext = useMemo(() => resolveTaskRouteContext({
    routeWorkspaceId: activeWorkspaceId,
    routeEnvironmentId: activeEnvironmentId,
    taskWorkspaceId: taskDetail?.task.workspace_id ?? null,
    taskEnvironmentId: taskDetail?.task.environment_id ?? null
  }), [
    activeEnvironmentId,
    activeWorkspaceId,
    taskDetail?.task.environment_id,
    taskDetail?.task.workspace_id
  ]);
  const taskWorkspaceId = taskRouteContext.workspaceId ?? activeWorkspaceId;
  const taskEnvironmentId = taskRouteContext.environmentId ?? activeEnvironmentId;
  const standaloneHref = useMemo(() => {
    if (!taskWorkspaceId || !taskRouteContext.projectId) {
      return null;
    }

    return buildTaskRoutePath({
      workspaceId: taskWorkspaceId,
      projectId: taskRouteContext.projectId,
      taskId
    });
  }, [taskId, taskRouteContext.projectId, taskWorkspaceId]);

  return { taskWorkspaceId, taskEnvironmentId, standaloneHref };
}
