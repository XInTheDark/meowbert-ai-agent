import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

export function ArchivedProjectsPanel(props: { count: number; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="workbench-panel padded project-archive-panel">
      <button
        type="button"
        className="btn ghost project-archive-toggle"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        title={expanded ? "Hide archived projects" : "Show archived projects"}
      >
        <span>
          {expanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
          Archived projects
        </span>
        <span className="muted-text">{props.count}</span>
      </button>
      {expanded ? <div className="project-index-grid">{props.children}</div> : null}
    </article>
  );
}
