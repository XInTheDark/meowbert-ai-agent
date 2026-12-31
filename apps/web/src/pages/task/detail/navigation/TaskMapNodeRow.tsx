import type { JSX } from "react";
import { ChevronRight } from "lucide-react";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapNodeView } from "../../../../task/taskMapState";

const MAP_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

export function TaskMapStatusDot(props: { status: TaskMapNodeView["step"]["status"] }): JSX.Element {
  return <span className={`task-map-dot ${props.status}`} aria-hidden="true" />;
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
  expanded: boolean;
  onToggle: (id: string) => void;
  onJump: (messageId: string) => void;
  onDrillCalls: (node: TaskMapNodeView) => void;
}): JSX.Element {
  const { node, isChild = false, expanded } = props;
  const { step } = node;
  const hasChildren = node.children.length > 0;
  const isActiveLeaf = step.status === "active" && !hasChildren;
  const callCount = node.scopedCalls.length;
  const preview = step.note ? notePreview(step.note) : null;

  return (
    <div className={`task-map-node${isChild ? " is-child" : ""}${isActiveLeaf ? " is-active" : ""}`}>
      <div className="task-map-node-row">
        <TaskMapStatusDot status={step.status} />
        <div className="task-map-node-content">
          <div className="task-map-node-head">
            <button
              type="button"
              className={`task-map-node-title${step.status === "pending" ? " is-pending" : ""}`}
              aria-expanded={expanded}
              onClick={() => props.onToggle(step.id)}
            >
              {step.title}
            </button>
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
                <div className="task-map-prose">
                  <ConversationMessageContent
                    content={step.note}
                    displayPreferences={MAP_PROSE_PREFERENCES}
                    forceExpanded
                  />
                </div>
              ) : null}
              {step.refs.length > 0 ? (
                <div className="task-map-refs" aria-label="References">
                  {step.refs.map((ref, index) => (
                    <span key={ref} className="task-map-ref-item">
                      {index > 0 ? <span className="task-map-ref-sep" aria-hidden="true">·</span> : null}
                      <span>{ref}</span>
                    </span>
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
              expanded={true}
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
