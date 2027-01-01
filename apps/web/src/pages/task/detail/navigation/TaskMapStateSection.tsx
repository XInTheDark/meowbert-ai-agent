import { useState, type JSX } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { ConversationMessageContent } from "../../../../components/taskConversation/ConversationMessageContent";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../../../task/taskPagePreferences";
import type { TaskMapStateSectionView } from "../../../../task/taskMapState";

const STATE_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

function bodyPreview(body: string): string {
  return body
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function TaskMapStateSection(props: {
  sections: TaskMapStateSectionView[];
  onJump: (messageId: string) => void;
}): JSX.Element {
  const { sections, onJump } = props;
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const toggle = (id: string) => {
    setCollapsedIds((current) => ({ ...current, [id]: !current[id] }));
  };

  return (
    <section className="task-map-section task-map-state" aria-label="Task state">
      <div className="task-map-section-head">
        <h3 className="task-map-section-title">Task state</h3>
        {sections.length > 1 ? (
          <span className="task-map-section-meta">{sections.length} sections</span>
        ) : null}
      </div>
      <div className="task-map-state-list">
        {sections.map(({ section, turnNumber, jumpMessageId }) => {
          const isCollapsed = collapsedIds[section.id] === true;
          const preview = section.body ? bodyPreview(section.body) : null;
          return (
            <article key={section.id} className="task-map-state-item">
              <div className="task-map-state-head">
                <button
                  type="button"
                  className="task-map-state-trigger"
                  aria-expanded={!isCollapsed}
                  onClick={() => toggle(section.id)}
                >
                  <span className="task-map-state-chevron" aria-hidden="true">
                    {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  </span>
                  <span className="task-map-state-heading">{section.title}</span>
                </button>
                {jumpMessageId ? (
                  <button
                    type="button"
                    className="task-map-meta-btn"
                    title={turnNumber ? `Jump to turn ${turnNumber}` : "Jump to turn"}
                    onClick={() => onJump(jumpMessageId)}
                  >
                    {turnNumber ? `T${turnNumber}` : "Jump"}
                  </button>
                ) : null}
              </div>

              {isCollapsed && preview ? (
                <p className="task-map-node-preview task-map-state-preview">{preview}</p>
              ) : null}

              {!isCollapsed ? (
                <div className="task-map-state-body">
                  {section.body ? (
                    <div className="task-map-prose">
                      <ConversationMessageContent
                        content={section.body}
                        displayPreferences={STATE_PROSE_PREFERENCES}
                        forceExpanded
                      />
                    </div>
                  ) : null}
                  {section.refs.length > 0 ? (
                    <div className="task-map-refs" aria-label="References">
                      {section.refs.map((ref) => (
                        <span key={ref} className="task-map-ref-chip">{ref}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </section>
  );
}
