import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

// The Project shown (null: workspace Memory) and whether history is open, kept in the URL.
export function useMemoryScope(activeProjectId: string | null, projects: Array<{ id: string }>) {
  const [params, setParams] = useSearchParams();
  const raw = params.get("project");
  const wanted = raw === null ? activeProjectId : raw || null;
  const projectId = wanted && projects.some((project) => project.id === wanted) ? wanted : null;
  const history = params.get("view") === "history";

  const setScope = useCallback((id: string | null) => setParams({ project: id ?? "" }), [setParams]);
  const openHistory = useCallback(() => setParams({ project: projectId ?? "", view: "history" }), [projectId, setParams]);
  const closeHistory = useCallback(() => setParams({ project: projectId ?? "" }), [projectId, setParams]);

  return { projectId, history, setScope, openHistory, closeHistory };
}
