import { Link } from "react-router-dom";
import type { MemoryRefresh } from "./useMemoryOverview";

// A refresh that is under way, or the failure of the last one.
export function MemoryRefreshStatus(props: { refresh: MemoryRefresh | null; workspaceId: string; projectId: string }) {
  const { refresh } = props;
  if (!refresh || refresh.status === "succeeded") return null;
  const failed = refresh.status === "failed";
  return (
    <p className={`memory-refresh-status${failed ? " error-text" : ""}`} role="status">
      {failed ? `The last memory refresh failed${refresh.error_summary ? `: ${refresh.error_summary}` : "."}` : "Refreshing this Project's memory from recent tasks."}{" "}
      {refresh.task_id ? <Link className="memory-link" to={`/app/${props.workspaceId}/projects/${props.projectId}/tasks/${refresh.task_id}`}>Open task</Link> : null}
    </p>
  );
}
