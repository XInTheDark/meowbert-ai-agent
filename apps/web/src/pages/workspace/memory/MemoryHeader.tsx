import { History, RefreshCw } from "lucide-react";
import { MemoryMoreMenu, type MemoryMoreAction } from "./MemoryMoreMenu";

interface MemoryHeaderProps {
  projects: Array<{ id: string; name: string }>;
  projectId: string | null;
  onScopeChange: (projectId: string | null) => void;
  // Null where a memory refresh can't be run.
  onRefresh: (() => void) | null;
  refreshing: boolean;
  onHistory: (() => void) | null;
  moreActions: MemoryMoreAction[];
}

export function MemoryHeader(props: MemoryHeaderProps) {
  return (
    <div className="memory-head">
      <h2 className="memory-title">Memory</h2>
      <div className="memory-scope" role="group" aria-label="Which memory">
        <button type="button" className={props.projectId ? "" : "active"} aria-pressed={!props.projectId} onClick={() => props.onScopeChange(null)}>Workspace</button>
        <select aria-label="Project" className={props.projectId ? "active" : ""} value={props.projectId ?? ""}
          onChange={(event) => props.onScopeChange(event.target.value || null)}>
          <option value="" disabled>Project</option>
          {props.projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
      </div>
      <span className="memory-head-spacer" />
      {props.onRefresh ? (
        <button className="btn ghost" type="button" disabled={props.refreshing} onClick={props.onRefresh} aria-label="Refresh" title="Update this Project's memory from recent tasks">
          <RefreshCw size={15} /> <span className="memory-button-label">{props.refreshing ? "Queueing…" : "Refresh"}</span>
        </button>
      ) : null}
      {props.onHistory ? (
        <button className="btn ghost" type="button" onClick={props.onHistory} aria-label="History" title="History">
          <History size={15} /> <span className="memory-button-label">History</span>
        </button>
      ) : null}
      <MemoryMoreMenu actions={props.moreActions} />
    </div>
  );
}
