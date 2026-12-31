import { useEffect, useMemo, useRef, useState, type JSX } from "react";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import type { TaskProgress, TaskProgressStep } from "@meowbert/shared/task-progress";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../task/taskPagePreferences";
import { ActivityArtifactChips } from "./ActivityArtifactChips";
import { ConversationMessageContent } from "./ConversationMessageContent";
import { useOpenTaskMap } from "./TaskMapActionContext";

const ANCHOR_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

function getRailSteps(steps: TaskProgressStep[]): TaskProgressStep[] {
  const parentIds = new Set(steps.map((step) => step.parentId).filter((id): id is string => Boolean(id)));
  const leaves = steps.filter((step) => !parentIds.has(step.id));
  return leaves.length > 0 ? leaves : steps;
}

function defaultSelectedStepId(steps: TaskProgressStep[]): string | null {
  const active = [...steps].reverse().find((step) => step.status === "active");
  if (active) return active.id;
  const doneOrNote = [...steps].reverse().find((step) => step.status === "done" || step.status === "note");
  return doneOrNote?.id ?? steps[0]?.id ?? null;
}

function formatCallCount(count: number): string {
  return `${count} call${count !== 1 ? "s" : ""}`;
}

export interface LiveMapAnchorProps {
  title: string;
  count: number;
  secondaryLabel?: string | null;
  detail?: string | null;
  progress: TaskProgress;
  artifactPaths: string[];
  running: boolean;
  active: boolean;
  onInspectCalls: () => void;
}

export function LiveMapAnchor(props: LiveMapAnchorProps): JSX.Element {
  const { progress, running, active, artifactPaths, title, count, secondaryLabel, detail } = props;
  const openTaskMap = useOpenTaskMap();
  const railSteps = useMemo(() => getRailSteps(progress.steps), [progress.steps]);
  const autoStepId = useMemo(() => defaultSelectedStepId(railSteps), [railSteps]);
  const [manualStepId, setManualStepId] = useState<string | null>(null);
  const lastAutoStepRef = useRef<string | null>(autoStepId);
  const stripRef = useRef<HTMLDivElement>(null);

  // Follow the agent's active node automatically when it advances, unless the user clicks another tab.
  useEffect(() => {
    if (autoStepId !== lastAutoStepRef.current) {
      lastAutoStepRef.current = autoStepId;
      setManualStepId(null);
    }
  }, [autoStepId]);

  const selectedId = manualStepId && railSteps.some((step) => step.id === manualStepId)
    ? manualStepId
    : autoStepId;
  const focused = railSteps.find((step) => step.id === selectedId) ?? null;

  useEffect(() => {
    if (!selectedId || !stripRef.current) return;
    const button = stripRef.current.querySelector<HTMLElement>(`[data-map-step-id="${CSS.escape(selectedId)}"]`);
    if (button && typeof button.scrollIntoView === "function") {
      button.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [selectedId]);

  const workSteps = railSteps.filter((step) => step.status !== "note");
  const doneCount = workSteps.filter((step) => step.status === "done").length;
  const footerMeta = [title, formatCallCount(count), secondaryLabel].filter(Boolean).join(", ");

  return (
    <div className={`live-map-anchor${running ? " running" : ""}${active ? " active" : ""}`}>
      <div className="live-map-anchor-head">
        <div className="live-map-anchor-title-group">
          <span className={`live-map-dot ${running ? "active" : "done"}`} aria-hidden="true" />
          <span className="live-map-anchor-title">{progress.goal || "Task Map"}</span>
        </div>
        <div className="live-map-anchor-actions">
          {workSteps.length > 0 ? (
            <span className="live-map-anchor-count">{doneCount}/{workSteps.length} done</span>
          ) : null}
          {openTaskMap ? (
            <button type="button" className="live-map-open-btn" onClick={openTaskMap}>
              <span>Map</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {railSteps.length > 0 ? (
        <div className="live-map-strip-wrap">
          <div className="live-map-strip" ref={stripRef} role="tablist" aria-label="Task map">
            {railSteps.map((step) => {
              const isSelected = step.id === focused?.id;
              return (
                <button
                  key={step.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-map-step-id={step.id}
                  className={`live-map-tab${isSelected ? " selected" : ""}`}
                  onClick={() => setManualStepId(step.id)}
                >
                  <span className={`live-map-dot ${step.status}`} aria-hidden="true" />
                  <span>{step.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="live-map-anchor-body">
        {focused ? (
          <>
            <div className="live-map-focused-head">
              <span className="live-map-focused-title">{focused.title}</span>
              {focused.status === "note" ? <span className="live-map-focused-kind">Note</span> : null}
            </div>
            {focused.note ? (
              <div className="live-map-prose">
                <ConversationMessageContent
                  content={focused.note}
                  displayPreferences={ANCHOR_PROSE_PREFERENCES}
                  forceExpanded
                />
              </div>
            ) : progress.status ? (
              <div className="live-map-prose">
                <ConversationMessageContent
                  content={progress.status}
                  displayPreferences={ANCHOR_PROSE_PREFERENCES}
                  forceExpanded
                />
              </div>
            ) : null}
            {focused.refs.length > 0 ? (
              <div className="live-map-refs">
                {focused.refs.map((ref, index) => (
                  <span key={ref} className="live-map-ref-item">
                    {index > 0 ? <span className="live-map-ref-sep" aria-hidden="true">·</span> : null}
                    <span>{ref}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </>
        ) : progress.status ? (
          <div className="live-map-prose">
            <ConversationMessageContent
              content={progress.status}
              displayPreferences={ANCHOR_PROSE_PREFERENCES}
              forceExpanded
            />
          </div>
        ) : null}
        <ActivityArtifactChips paths={artifactPaths} />
      </div>

      <button type="button" className="live-map-anchor-footer" onClick={props.onInspectCalls}>
        <span className={`live-map-anchor-live${running ? " running" : ""}`}>
          {detail || footerMeta}
        </span>
        <span className="live-map-anchor-calls">
          <span>{detail ? footerMeta : "Inspect calls"}</span>
          <ChevronRight size={13} aria-hidden="true" />
        </span>
      </button>
    </div>
  );
}
