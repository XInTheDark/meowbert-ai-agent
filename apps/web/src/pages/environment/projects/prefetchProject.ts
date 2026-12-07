import { API_CACHE_TTLS } from "../../../lib/api-cache";
import type { ApiClient } from "../../../lib/api";
import type { Project } from "../../../lib/types";
import { buildTaskListPath } from "../overview/projectOverviewUtils";
import { DEFAULT_PAGE_SIZE } from "../overview/projectOverviewTypes";

/** Warms what opening a project loads first: its record, the workspace bootstrap and its first task page. */
export function prefetchProject(api: Pick<ApiClient, "primeGet" | "prefetchGet">, workspaceId: string | null, project: Project): void {
  api.primeGet?.(`/api/projects/${project.id}`, project);
  void api.prefetchGet?.(`/api/workspaces/${workspaceId}/bootstrap?projectId=${project.id}`, {
    ttlMs: API_CACHE_TTLS.workspaceMetadata
  }).catch(() => {});
  void api.prefetchGet?.(buildTaskListPath({
    projectId: project.id,
    query: "",
    status: [],
    taskType: [],
    folderFilter: "all",
    scope: "active",
    sortBy: "updated_at",
    sortDir: "desc",
    page: 1,
    pageSize: DEFAULT_PAGE_SIZE
  }), { ttlMs: API_CACHE_TTLS.taskList }).catch(() => {});
}
