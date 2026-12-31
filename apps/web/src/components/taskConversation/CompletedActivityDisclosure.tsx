import { type JSX, useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { isTaskMessageExpanded, persistTaskMessageExpanded } from "../../task/taskMessageExpansionPreferences";
import { useOpenTaskMap } from "./TaskMapActionContext";

// Folds a finished activity group down to one quiet row; open state is remembered per group.
export function CompletedActivityDisclosure(props: {
  title: string;
  count: number;
  secondaryLabel?: string | null;
  hasMap?: boolean;
  expansionKey?: string;
  active?: boolean;
  forceExpanded?: boolean;
  children: ReactNode;
}): JSX.Element {
  const [isExpanded, setIsExpanded] = useState(() => isTaskMessageExpanded(props.expansionKey));
  const openTaskMap = useOpenTaskMap();

  useEffect(() => {
    setIsExpanded(isTaskMessageExpanded(props.expansionKey));
  }, [props.expansionKey]);

  const toggleExpanded = useCallback((): void => {
    setIsExpanded((current) => {
      persistTaskMessageExpanded(props.expansionKey, !current);
      return !current;
    });
  }, [props.expansionKey]);

  const showBody = isExpanded || props.forceExpanded === true;
  const meta = [`${props.count} call${props.count === 1 ? "" : "s"}`, props.secondaryLabel].filter(Boolean).join(", ");

  return (
    <div className={`activity-disclosure${showBody ? " expanded" : ""}`}>
      <div className="activity-disclosure-row">
        <button
          type="button"
          className={`activity-disclosure-toggle${props.active && !showBody ? " active" : ""}`}
          aria-expanded={showBody}
          onClick={toggleExpanded}
        >
          <span className="activity-disclosure-title">{props.title}</span>
          <span className="activity-disclosure-meta">{meta}</span>
          <ChevronRight size={14} className="activity-disclosure-chevron" aria-hidden="true" />
        </button>
        {props.hasMap && openTaskMap ? (
          <button
            type="button"
            className="activity-disclosure-map-btn"
            onClick={openTaskMap}
            title="Open task map"
          >
            <span>Map</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {showBody ? <div className="activity-disclosure-body">{props.children}</div> : null}
    </div>
  );
}
