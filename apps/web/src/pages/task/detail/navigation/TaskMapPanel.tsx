import { useState, type JSX } from "react";
import { ArrowLeft } from "lucide-react";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { formatToolPreviewName } from "../../../../components/taskConversation/shared";
import { getToolMessageStepSummary } from "../../../../task/activityStepSummaries";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapNodeView, TaskMapState } from "../../../../task/taskMapState";
import type { TaskMessage } from "../../../../lib/types";
import { ConversationOutline } from "./ConversationOutline";
import { TaskMapNodeRow } from "./TaskMapNodeRow";

const MAP_SUMMARY_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

function NodeCallsDrillView(props: {
  node: TaskMapNodeView;
  onBack: () => void;
  onInspectCalls?: (node: TaskMapNodeView, calls: TaskMessage[]) => void;
}): JSX.Element {
  const { node } = props;
  return (
    <div className="task-map-drill">
      <div className="task-map-drill-head">
        <button type="button" className="task-map-back-btn" onClick={props.onBack}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Back to Map</span>
        </button>
        <span className="task-map-drill-count">
          {node.scopedCalls.length} call{node.scopedCalls.length === 1 ? "" : "s"}
        </span>
      </div>
      <div className="task-map-drill-summary">
        <strong>{node.step.title}</strong>
        {node.step.note ? <p>{node.step.note}</p> : null}
      </div>
      <div className="task-map-drill-list">
        {node.scopedCalls.map((call) => {
          const toolName = typeof call.content_json?.tool === "string" ? formatToolPreviewName(call.content_json.tool) : "Tool";
          const summary = getToolMessageStepSummary(call);
          return (
            <button
              key={call.id}
              type="button"
              className="task-map-drill-item"
              onClick={() => props.onInspectCalls?.(node, node.scopedCalls)}
            >
              <span className="task-map-drill-tool">{toolName}</span>
              <span className="task-map-drill-text">{summary ?? toolName}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function isDefaultExpanded(node: TaskMapNodeView): boolean {
  if (node.step.status === "active") return true;
  return node.children.some((child) => child.step.status === "active");
}

export function TaskMapPanel(props: {
  mapState: TaskMapState;
  showAll: boolean;
  legacyOutlineMarkdown: string | null;
  onJump: (messageId: string) => void;
  onInspectCalls?: (node: TaskMapNodeView, calls: TaskMessage[]) => void;
}): JSX.Element {
  const { mapState, showAll, legacyOutlineMarkdown, onJump, onInspectCalls } = props;
  const [toggledIds, setToggledIds] = useState<Record<string, boolean>>({});
  const [drilledNodeId, setDrilledNodeId] = useState<string | null>(null);

  if (!mapState.progress) {
    if (legacyOutlineMarkdown) {
      return <ConversationOutline markdown={legacyOutlineMarkdown} onJump={onJump} />;
    }
    return (
      <div className="task-map-empty">
        <p className="muted-text">The task map will appear here as the agent works.</p>
      </div>
    );
  }

  const drilledNode = drilledNodeId
    ? mapState.flatNodes.find((node) => node.step.id === drilledNodeId) ?? null
    : null;
  if (drilledNode) {
    return (
      <NodeCallsDrillView
        node={drilledNode}
        onBack={() => setDrilledNodeId(null)}
        onInspectCalls={onInspectCalls}
      />
    );
  }

  const handleToggle = (id: string) => {
    setToggledIds((current) => {
      const node = mapState.flatNodes.find((item) => item.step.id === id);
      const currentlyExpanded = showAll || (current[id] ?? (node ? isDefaultExpanded(node) : false));
      return { ...current, [id]: !currentlyExpanded };
    });
  };

  return (
    <div
      className="task-map-body"
      onClickCapture={(event) => {
        const anchor = event.target instanceof Element ? event.target.closest("a") : null;
        const match = /^#message-([0-9a-f-]{36})$/i.exec(anchor?.getAttribute("href") ?? "");
        if (match) {
          event.preventDefault();
          event.stopPropagation();
          onJump(match[1]);
        }
      }}
    >
      {mapState.progress.goal || mapState.progress.status ? (
        <div className="task-map-overview">
          {mapState.progress.goal ? <h2 className="task-map-goal">{mapState.progress.goal}</h2> : null}
          {mapState.progress.status ? (
            <div className="task-map-prose task-map-status">
              <ConversationMessageContent
                content={mapState.progress.status}
                displayPreferences={MAP_SUMMARY_PREFERENCES}
                forceExpanded
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="task-map-tree">
        {mapState.roots.map((node) => {
          const expanded = showAll || (toggledIds[node.step.id] ?? isDefaultExpanded(node));
          return (
            <TaskMapNodeRow
              key={node.step.id}
              node={node}
              expanded={expanded}
              onToggle={handleToggle}
              onJump={onJump}
              onDrillCalls={(selected) => setDrilledNodeId(selected.step.id)}
            />
          );
        })}
      </div>
    </div>
  );
}
