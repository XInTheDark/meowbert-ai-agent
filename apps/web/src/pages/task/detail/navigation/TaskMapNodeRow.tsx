import type { JSX } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { ActivitySpinner } from "../../../../components/ActivityIndicators";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapNodeView } from "../../../../task/taskMapState";

const MAP_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

export function TaskMapStatusMarker(props: {
  status: TaskMapNodeView["step"]["status"];
  running?: boolean;
}): JSX.Element {
  if (props.status === "done") {
    return (
      <span className="task-map-marker done" aria-hidden="true">
        <Check size={10} strokeWidth={2.75} />
      </span>
    );
  }
  if (props.status === "active") {
    return (
      <span className={`task-map-marker active${props.running ? " running" : ""}`} aria-hidden="true">
        {props.running ? <ActivitySpinner size={12} /> : <span className="task-map-marker-dot" />}
      </span>
    );
  }
  return <span className={`task-map-marker ${props.status}`} aria-hidden="true" />;
}

function notePreview(note: string): string {
  return note
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function TaskMapNodeRow(props: {
  node: TaskMapNodeView;
  isChild?: boolean;
  running?: boolean;
  isExpanded: (node: TaskMapNodeView) => boolean;
  onToggle: (id: string) => void;
  onJump: (messageId: string) => void;
  onDrillCalls: (node: TaskMapNodeView) => void;
}): JSX.Element {
  const { node, isChild = false, running = false, isExpanded } = props;
  const expanded = isExpanded(node);
  const { step } = node;
  const hasChildren = node.children.length > 0;
  const hasDetails = Boolean(step.note || step.refs.length > 0 || node.liveToolText || hasChildren);
  const isActiveLeaf = step.status === "active" && !hasChildren;
  const callCount = node.scopedCalls.length;
  const preview = step.note ? notePreview(step.note) : null;

  return (
    <div className={`task-map-node ${step.status}${isChild ? " is-child" : ""}${isActiveLeaf ? " is-active" : ""}`}>
      <div className="task-map-node-row">
        <TaskMapStatusMarker status={step.status} running={running && step.status === "active"} />
        <div className="task-map-node-content">
          <div className="task-map-node-head">
            {hasDetails ? (
              <button
                type="button"
                className={`task-map-node-title${step.status === "pending" ? " is-pending" : ""}`}
                aria-expanded={expanded}
                onClick={() => props.onToggle(step.id)}
              >
                <span>{step.title}</span>
                <span className="task-map-node-chevron" aria-hidden="true">
                  {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                </span>
              </button>
            ) : (
              <span className={`task-map-node-title is-static${step.status === "pending" ? " is-pending" : ""}`}>
                {step.title}
              </span>
            )}
            <div className="task-map-node-meta">
              {node.jumpMessageId ? (
                <button
                  type="button"
                  className="task-map-meta-btn"
                  title={node.turnNumber ? `Jump to turn ${node.turnNumber}` : "Jump to turn"}
                  onClick={() => props.onJump(node.jumpMessageId!)}
                >
                  {node.turnNumber ? `T${node.turnNumber}` : "Jump"}
                </button>
              ) : null}
              {callCount > 0 && !hasChildren ? (
                <button
                  type="button"
                  className="task-map-meta-btn task-map-calls-btn"
                  title={`Inspect ${callCount} tool call${callCount === 1 ? "" : "s"}`}
                  onClick={() => props.onDrillCalls(node)}
                >
                  <span>{callCount}</span>
                  <ChevronRight size={12} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </div>

          {!expanded && preview ? (
            <p className="task-map-node-preview">{preview}</p>
          ) : null}

          {expanded ? (
            <div className="task-map-node-body">
              {step.note ? (
                <div className={`task-map-prose${isActiveLeaf ? " is-active" : ""}`}>
                  <ConversationMessageContent
                    content={step.note}
                    displayPreferences={MAP_PROSE_PREFERENCES}
                    forceExpanded
                  />
                </div>
              ) : null}
              {step.refs.length > 0 ? (
                <div className="task-map-refs" aria-label="References">
                  {step.refs.map((ref) => (
                    <span key={ref} className="task-map-ref-chip">{ref}</span>
                  ))}
                </div>
              ) : null}
              {node.liveToolText ? (
                <div className="task-map-live-line">{node.liveToolText}</div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {expanded && hasChildren ? (
        <div className="task-map-children">
          {node.children.map((child) => (
            <TaskMapNodeRow
              key={child.step.id}
              node={child}
              isChild
              running={running}
              isExpanded={isExpanded}
              onToggle={props.onToggle}
              onJump={props.onJump}
              onDrillCalls={props.onDrillCalls}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
