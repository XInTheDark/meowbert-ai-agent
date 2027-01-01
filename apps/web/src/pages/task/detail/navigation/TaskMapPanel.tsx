import { useState, type JSX } from "react";
import { ArrowLeft, ChevronDown, ChevronRight } from "lucide-react";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { formatToolPreviewName } from "../../../../components/taskConversation/shared";
import { getToolMessageStepSummary } from "../../../../task/activityStepSummaries";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapNodeView, TaskMapState } from "../../../../task/taskMapState";
import type { TaskMessage } from "../../../../lib/types";
import { ConversationOutline } from "./ConversationOutline";
import { TaskMapMilestones } from "./TaskMapMilestones";
import { TaskMapNodeRow } from "./TaskMapNodeRow";
import { TaskMapStateSection } from "./TaskMapStateSection";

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

function OngoingSection(props: {
  mapState: TaskMapState;
  toggledIds: Record<string, boolean>;
  onToggleNode: (id: string) => void;
  onJump: (messageId: string) => void;
  onDrillCalls: (node: TaskMapNodeView) => void;
}): JSX.Element | null {
  const { mapState, toggledIds, onToggleNode, onJump, onDrillCalls } = props;
  const [showPhaseCompleted, setShowPhaseCompleted] = useState(false);
  const showInlineDone = mapState.milestones.length > 0 && mapState.completedNodes.length > 0;
  const hasOngoing = mapState.ongoingNodes.length > 0 || (mapState.isRunning && Boolean(mapState.liveToolText));

  if (!hasOngoing) return null;

  const progressPct = mapState.totalWorkCount > 0
    ? Math.round((mapState.doneWorkCount / mapState.totalWorkCount) * 100)
    : 0;

  return (
    <section className="task-map-ongoing" aria-label="Ongoing work">
      <div className="task-map-section-head task-map-ongoing-head">
        <div className="task-map-ongoing-label">
          <span className={`task-map-dot ${mapState.isRunning ? "active" : "idle"}`} aria-hidden="true" />
          <h3 className="task-map-section-title">Ongoing</h3>
        </div>
        {mapState.totalWorkCount > 0 ? (
          <span className="task-map-section-meta">
            {mapState.doneWorkCount}/{mapState.totalWorkCount} done
          </span>
        ) : null}
      </div>

      {mapState.totalWorkCount > 0 ? (
        <div className="task-map-progress-track" aria-hidden="true">
          <span className="task-map-progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
      ) : null}

      <div className="task-map-ongoing-list">
        {mapState.ongoingNodes.map((node) => (
          <TaskMapNodeRow
            key={node.step.id}
            node={node}
            running={mapState.isRunning}
            isExpanded={(item) => toggledIds[item.step.id] ?? isDefaultExpanded(item)}
            onToggle={onToggleNode}
            onJump={onJump}
            onDrillCalls={onDrillCalls}
          />
        ))}

        {mapState.ongoingNodes.length === 0 && mapState.liveToolText ? (
          <div className="task-map-live-standalone">{mapState.liveToolText}</div>
        ) : null}

        {showInlineDone ? (
          <div className="task-map-phase-done">
            <button
              type="button"
              className="task-map-phase-done-btn"
              aria-expanded={showPhaseCompleted}
              onClick={() => setShowPhaseCompleted((value) => !value)}
            >
              {showPhaseCompleted ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
              <span>{mapState.completedNodes.length} completed in current plan</span>
            </button>
            {showPhaseCompleted ? (
              <div className="task-map-phase-done-list">
                {mapState.completedNodes.map((node) => (
                  <TaskMapNodeRow
                    key={node.step.id}
                    node={node}
                    isExpanded={(item) => toggledIds[item.step.id] ?? false}
                    onToggle={onToggleNode}
                    onJump={onJump}
                    onDrillCalls={onDrillCalls}
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function TaskMapPanel(props: {
  mapState: TaskMapState;
  legacyOutlineMarkdown: string | null;
  onJump: (messageId: string) => void;
  onInspectCalls?: (node: TaskMapNodeView, calls: TaskMessage[]) => void;
}): JSX.Element {
  const { mapState, legacyOutlineMarkdown, onJump, onInspectCalls } = props;
  const [toggledIds, setToggledIds] = useState<Record<string, boolean>>({});
  const [drilledNodeId, setDrilledNodeId] = useState<string | null>(null);

  if (!mapState.progress) {
    if (legacyOutlineMarkdown) {
      return <ConversationOutline markdown={legacyOutlineMarkdown} onJump={onJump} />;
    }
    return (
      <div className="task-map-empty">
        <p className="muted-text">The task map will capture ongoing work, evolving state, and milestones as the agent works.</p>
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
      const currentlyExpanded = current[id] ?? (node ? isDefaultExpanded(node) : false);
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
        <header className="task-map-overview">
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
        </header>
      ) : null}

      <OngoingSection
        mapState={mapState}
        toggledIds={toggledIds}
        onToggleNode={handleToggle}
        onJump={onJump}
        onDrillCalls={(selected) => setDrilledNodeId(selected.step.id)}
      />

      {mapState.stateSections.length > 0 ? (
        <TaskMapStateSection sections={mapState.stateSections} onJump={onJump} />
      ) : legacyOutlineMarkdown ? (
        <section className="task-map-section task-map-state" aria-label="Task state">
          <div className="task-map-section-head">
            <h3 className="task-map-section-title">Task state</h3>
          </div>
          <ConversationOutline markdown={legacyOutlineMarkdown} onJump={onJump} />
        </section>
      ) : null}

      <TaskMapMilestones
        milestones={mapState.milestones}
        completedFallbackNodes={mapState.milestones.length === 0 ? mapState.completedNodes : []}
        onJump={onJump}
        onDrillCalls={(selected) => setDrilledNodeId(selected.step.id)}
      />
    </div>
  );
}
