import { useState, type JSX } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapMilestoneView, TaskMapNodeView } from "../../../../task/taskMapState";

const MILESTONE_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

interface TrailEntry {
  id: string;
  title: string;
  body: string | null;
  refs: string[];
  turnNumber: number | null;
  jumpMessageId: string | null;
  completedNode: TaskMapNodeView | null;
}

function previewText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function toMilestoneEntries(milestones: TaskMapMilestoneView[]): TrailEntry[] {
  return milestones.map(({ milestone, turnNumber, jumpMessageId }) => ({
    id: milestone.id,
    title: milestone.title,
    body: milestone.summary,
    refs: milestone.refs,
    turnNumber,
    jumpMessageId,
    completedNode: null
  }));
}

function toCompletedEntries(nodes: TaskMapNodeView[]): TrailEntry[] {
  return nodes.map((node) => ({
    id: node.step.id,
    title: node.step.title,
    body: node.step.note,
    refs: node.step.refs,
    turnNumber: node.turnNumber,
    jumpMessageId: node.jumpMessageId,
    completedNode: node
  }));
}

export function TaskMapMilestones(props: {
  milestones: TaskMapMilestoneView[];
  completedFallbackNodes: TaskMapNodeView[];
  onJump: (messageId: string) => void;
  onDrillCalls: (node: TaskMapNodeView) => void;
}): JSX.Element | null {
  const { milestones, completedFallbackNodes, onJump, onDrillCalls } = props;
  const usingMilestones = milestones.length > 0;
  const entries = usingMilestones
    ? toMilestoneEntries(milestones)
    : toCompletedEntries(completedFallbackNodes);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandAll, setExpandAll] = useState(false);

  if (entries.length === 0) return null;

  const expandableCount = entries.filter((item) => Boolean(item.body || item.refs.length > 0)).length;

  const toggleEntry = (id: string) => {
    setExpandedIds((current) => ({
      ...current,
      [id]: !(id in current ? current[id] : expandAll)
    }));
  };

  const toggleAll = () => {
    const next = !expandAll;
    setExpandAll(next);
    setExpandedIds({});
  };

  return (
    <section className="task-map-section task-map-milestones" aria-label={usingMilestones ? "Milestones" : "Completed"}>
      <div className="task-map-section-head">
        <h3 className="task-map-section-title">{usingMilestones ? "Milestones" : "Completed"}</h3>
        <div className="task-map-section-actions">
          <span className="task-map-section-meta">{entries.length}</span>
          {expandableCount >= 2 ? (
            <button type="button" className="task-map-section-action" onClick={toggleAll}>
              {expandAll ? "Collapse" : "Expand all"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="task-map-trail">
        {entries.map((entry, index) => {
          const hasDetails = Boolean(entry.body || entry.refs.length > 0);
          const expanded = entry.id in expandedIds ? expandedIds[entry.id] : expandAll;
          const preview = entry.body ? previewText(entry.body) : null;
          const callCount = entry.completedNode?.scopedCalls.length ?? 0;
          const isLast = index === entries.length - 1;

          return (
            <div key={entry.id} className={`task-map-trail-item${isLast ? " is-last" : ""}`}>
              <div className="task-map-trail-rail" aria-hidden="true">
                <span className="task-map-trail-marker">
                  <Check size={9} strokeWidth={2.75} />
                </span>
                {!isLast ? <span className="task-map-trail-line" /> : null}
              </div>

              <div className="task-map-trail-content">
                <div className="task-map-trail-head">
                  {hasDetails ? (
                    <button
                      type="button"
                      className="task-map-trail-title"
                      aria-expanded={expanded}
                      onClick={() => toggleEntry(entry.id)}
                    >
                      <span>{entry.title}</span>
                      <span className="task-map-trail-chevron" aria-hidden="true">
                        {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                      </span>
                    </button>
                  ) : (
                    <span className="task-map-trail-title is-static">{entry.title}</span>
                  )}

                  <div className="task-map-node-meta">
                    {entry.jumpMessageId ? (
                      <button
                        type="button"
                        className="task-map-meta-btn"
                        title={entry.turnNumber ? `Jump to turn ${entry.turnNumber}` : "Jump to turn"}
                        onClick={() => onJump(entry.jumpMessageId!)}
                      >
                        {entry.turnNumber ? `T${entry.turnNumber}` : "Jump"}
                      </button>
                    ) : null}
                    {entry.completedNode && callCount > 0 ? (
                      <button
                        type="button"
                        className="task-map-meta-btn task-map-calls-btn"
                        title={`Inspect ${callCount} tool call${callCount === 1 ? "" : "s"}`}
                        onClick={() => onDrillCalls(entry.completedNode!)}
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

                {expanded && hasDetails ? (
                  <div className="task-map-node-body">
                    {entry.body ? (
                      <div className="task-map-prose">
                        <ConversationMessageContent
                          content={entry.body}
                          displayPreferences={MILESTONE_PROSE_PREFERENCES}
                          forceExpanded
                        />
                      </div>
                    ) : null}
                    {entry.refs.length > 0 ? (
                      <div className="task-map-refs" aria-label="References">
                        {entry.refs.map((ref) => (
                          <span key={ref} className="task-map-ref-chip">{ref}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
