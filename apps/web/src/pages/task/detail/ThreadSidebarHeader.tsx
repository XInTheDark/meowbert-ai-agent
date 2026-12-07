import { ChevronLeft, ExternalLink, X } from "lucide-react";
import { TaskStatusBadge } from "../../../components/tasks/TaskStatusBadge";

export function ThreadSidebarHeader(props: {
  title: string;
  subtitle?: string | null;
  status?: string | null;
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  standaloneHref?: string | null;
}) {
  return (
    <div className="thread-sidebar-header">
      <div className="thread-sidebar-header-main">
        {props.canGoBack ? (
          <button type="button" className="thread-sidebar-header-btn" onClick={props.onBack} title="Back">
            <ChevronLeft size={16} />
          </button>
        ) : null}
        <div className="thread-sidebar-header-text">
          <div className="thread-sidebar-title-row">
            <strong>{props.title}</strong>
            {props.status ? (
              <TaskStatusBadge status={props.status} className="thread-sidebar-status" iconSize={12} />
            ) : null}
          </div>
          {props.subtitle ? <span>{props.subtitle}</span> : null}
        </div>
      </div>
      <div className="thread-sidebar-header-actions">
        {props.standaloneHref ? (
          <a
            className="thread-sidebar-header-btn"
            href={props.standaloneHref}
            target="_blank"
            rel="noreferrer"
            title="Open thread"
            aria-label="Open thread"
          >
            <ExternalLink size={15} />
          </a>
        ) : null}
        <button type="button" className="thread-sidebar-header-btn" onClick={props.onClose} title="Close threads">
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
