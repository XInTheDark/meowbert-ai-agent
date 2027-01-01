import { useMemo, useState, type JSX } from "react";
import { ArrowUpRight, Check, ChevronDown, ChevronRight } from "lucide-react";
import type { TaskProgress, TaskProgressStep } from "@meowbert/shared/task-progress";
import { buildDefaultTaskAssistantMessageDisplayPreferences } from "../../task/taskPagePreferences";
import { ActivitySpinner } from "../ActivityIndicators";
import { ActivityArtifactChips } from "./ActivityArtifactChips";
import { ConversationMessageContent } from "./ConversationMessageContent";
import { useOpenTaskMap } from "./TaskMapActionContext";

const ANCHOR_PROSE_PREFERENCES = {
  ...buildDefaultTaskAssistantMessageDisplayPreferences(),
  renderMarkdown: true,
  collapseLongMessages: false
};

const VISIBLE_RECENT_DONE_LIMIT = 3;

function getStepperSteps(steps: TaskProgressStep[]): TaskProgressStep[] {
  const parentIds = new Set(steps.map((step) => step.parentId).filter((id): id is string => Boolean(id)));
  const leaves = steps.filter((step) => !parentIds.has(step.id));
  const candidates = leaves.length > 0 ? leaves : steps;
  const work = candidates.filter((step) => step.status !== "note");
  return work.length > 0 ? work : candidates;
}

function partitionStepperSteps(steps: TaskProgressStep[]): {
  hiddenDone: TaskProgressStep[];
  visible: TaskProgressStep[];
} {
  const firstOpenIndex = steps.findIndex((step) => step.status !== "done");
  const leadingDoneCount = firstOpenIndex === -1 ? steps.length : firstOpenIndex;
  if (leadingDoneCount <= VISIBLE_RECENT_DONE_LIMIT + 1) {
    return { hiddenDone: [], visible: steps };
  }
  const hiddenCount = leadingDoneCount - VISIBLE_RECENT_DONE_LIMIT;
  return {
    hiddenDone: steps.slice(0, hiddenCount),
    visible: steps.slice(hiddenCount)
  };
}

function formatCallCount(count: number): string {
  return `${count} call${count !== 1 ? "s" : ""}`;
}

function StepStatusMarker(props: { status: TaskProgressStep["status"]; running: boolean }): JSX.Element {
  if (props.status === "done") {
    return (
      <span className="live-map-marker done" aria-hidden="true">
        <Check size={10} strokeWidth={2.75} />
      </span>
    );
  }
  if (props.status === "active") {
    return (
      <span className={`live-map-marker active${props.running ? " running" : ""}`} aria-hidden="true">
        {props.running ? <ActivitySpinner size={12} /> : <span className="live-map-marker-dot" />}
      </span>
    );
  }
  return <span className={`live-map-marker ${props.status}`} aria-hidden="true" />;
}

function LiveMapStepRow(props: {
  step: TaskProgressStep;
  running: boolean;
  expanded: boolean;
  isLast: boolean;
  onToggle: (id: string) => void;
}): JSX.Element {
  const { step, running, expanded, isLast, onToggle } = props;
  const hasDetails = Boolean(step.note || step.refs.length > 0);
  const isActive = step.status === "active";

  return (
    <div className={`live-map-step ${step.status}${expanded ? " expanded" : ""}${isLast ? " is-last" : ""}`}>
      <div className="live-map-step-rail" aria-hidden="true">
        <StepStatusMarker status={step.status} running={running} />
        {!isLast ? <span className="live-map-step-line" /> : null}
      </div>
      <div className="live-map-step-main">
        {hasDetails ? (
          <button
            type="button"
            className="live-map-step-trigger"
            aria-expanded={expanded}
            onClick={() => onToggle(step.id)}
          >
            <span className="live-map-step-title">{step.title}</span>
            <span className="live-map-step-chevron" aria-hidden="true">
              {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </span>
          </button>
        ) : (
          <div className="live-map-step-heading">
            <span className="live-map-step-title">{step.title}</span>
          </div>
        )}

        {expanded && hasDetails ? (
          <div className="live-map-step-body">
            {step.note ? (
              <div className={`live-map-prose${isActive ? " is-active" : ""}`}>
                <ConversationMessageContent
                  content={step.note}
                  displayPreferences={ANCHOR_PROSE_PREFERENCES}
                  forceExpanded
                />
              </div>
            ) : null}
            {step.refs.length > 0 ? (
              <div className="live-map-refs" aria-label="References">
                {step.refs.map((ref) => (
                  <span key={ref} className="live-map-ref-chip">{ref}</span>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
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
  const stepperSteps = useMemo(() => getStepperSteps(progress.steps), [progress.steps]);
  const [showEarlierDone, setShowEarlierDone] = useState(false);
  const [toggledByKey, setToggledByKey] = useState<Record<string, boolean>>({});

  const workSteps = stepperSteps.filter((step) => step.status !== "note");
  const doneCount = workSteps.filter((step) => step.status === "done").length;
  const allDone = workSteps.length > 0 && doneCount === workSteps.length;
  const progressPct = workSteps.length > 0 ? Math.round((doneCount / workSteps.length) * 100) : 0;
  const { hiddenDone, visible } = useMemo(() => partitionStepperSteps(stepperSteps), [stepperSteps]);
  const displayedSteps = showEarlierDone ? stepperSteps : visible;
  const footerMeta = [title, formatCallCount(count), secondaryLabel].filter(Boolean).join(", ");
  const stateCount = progress.state.length;

  const isStepExpanded = (step: TaskProgressStep): boolean => {
    const key = `${step.id}:${step.status}`;
    if (key in toggledByKey) return toggledByKey[key];
    return step.status === "active";
  };

  const toggleStep = (step: TaskProgressStep): void => {
    const key = `${step.id}:${step.status}`;
    setToggledByKey((current) => ({
      ...current,
      [key]: !(key in current ? current[key] : step.status === "active")
    }));
  };

  return (
    <div className={`live-map-anchor${running ? " running" : ""}${active ? " active" : ""}`}>
      <div className="live-map-anchor-head">
        <div className="live-map-anchor-title-group">
          <span className={`live-map-dot ${running ? "active" : allDone ? "done" : "idle"}`} aria-hidden="true" />
          <span className="live-map-anchor-title">{progress.goal || "Task Map"}</span>
        </div>
        <div className="live-map-anchor-actions">
          {workSteps.length > 0 ? (
            <span className="live-map-anchor-count">{doneCount}/{workSteps.length}</span>
          ) : null}
          {openTaskMap ? (
            <button type="button" className="live-map-open-btn" onClick={openTaskMap}>
              <span>{stateCount > 0 ? `Map (${stateCount})` : "Map"}</span>
              <ArrowUpRight size={13} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {workSteps.length > 0 ? (
        <div className="live-map-progress-track" aria-hidden="true">
          <span
            className={`live-map-progress-fill${allDone ? " is-done" : ""}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      ) : null}

      {progress.status ? (
        <div className="live-map-status-banner">
          <div className="live-map-prose live-map-status-prose">
            <ConversationMessageContent
              content={progress.status}
              displayPreferences={ANCHOR_PROSE_PREFERENCES}
              forceExpanded
            />
          </div>
        </div>
      ) : null}

      {displayedSteps.length === 0 && !progress.status && progress.state.length > 0 ? (
        <div className="live-map-status-banner">
          <div className="live-map-prose live-map-status-prose">
            {progress.state.map((section) => section.title).join(" · ")}
          </div>
        </div>
      ) : null}

      {displayedSteps.length > 0 ? (
        <div className="live-map-stepper" role="list" aria-label="Current progress">
          {hiddenDone.length > 0 && !showEarlierDone ? (
            <button
              type="button"
              className="live-map-earlier-btn"
              onClick={() => setShowEarlierDone(true)}
            >
              <ChevronRight size={12} aria-hidden="true" />
              <span>{hiddenDone.length} earlier completed {hiddenDone.length === 1 ? "step" : "steps"}</span>
            </button>
          ) : null}
          {displayedSteps.map((step, index) => (
            <div key={step.id} role="listitem">
              <LiveMapStepRow
                step={step}
                running={running}
                expanded={isStepExpanded(step)}
                isLast={index === displayedSteps.length - 1}
                onToggle={() => toggleStep(step)}
              />
            </div>
          ))}
        </div>
      ) : null}

      {artifactPaths.length > 0 ? (
        <div className="live-map-artifacts">
          <ActivityArtifactChips paths={artifactPaths} />
        </div>
      ) : null}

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
