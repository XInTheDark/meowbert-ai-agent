import type { JSX } from "react";
import { ChevronRight } from "lucide-react";
import type { TaskProgress } from "@meowbert/shared/task-progress";
import { ActivitySpinner } from "../ActivityIndicators";
import { ActivityArtifactChips } from "./ActivityArtifactChips";
import { ActivityStepTrail } from "./ActivityStepTrail";
import { LiveMapAnchor } from "./LiveMapAnchor";

export interface ToolActivitySummaryCardProps {
  kicker: string;
  title: string;
  count: number;
  preview?: string | null;
  secondaryLabel?: string | null;
  steps?: string[];
  progress?: TaskProgress | null;
  artifactPaths?: string[];
  badgeTone?: "default" | "running";
  running?: boolean;
  active?: boolean;
  showTitle?: boolean;
  onClick: () => void;
}

function formatCallCount(count: number): string {
  return `${count} call${count !== 1 ? "s" : ""}`;
}

function CountTitle(props: { title: string; count: number; running: boolean; secondaryLabel?: string | null }): JSX.Element {
  return (
    <div className="tool-activity-card-title-row">
      <span className="tool-activity-card-title">{props.title}</span>
      <span className={`tool-count-badge${props.running ? " running" : ""}`}>{formatCallCount(props.count)}</span>
      {props.secondaryLabel ? <span className="tool-activity-card-secondary-pill">{props.secondaryLabel}</span> : null}
    </div>
  );
}

export function ToolActivitySummaryCard(props: ToolActivitySummaryCardProps): JSX.Element {
  const {
    kicker,
    title,
    count,
    preview,
    secondaryLabel,
    steps = [],
    progress = null,
    artifactPaths = [],
    badgeTone = "default",
    active = false,
    showTitle = true,
    onClick
  } = props;
  const running = badgeTone === "running" || props.running === true;

  if (progress) {
    return (
      <LiveMapAnchor
        title={title}
        count={count}
        secondaryLabel={secondaryLabel}
        detail={steps[steps.length - 1] ?? null}
        progress={progress}
        artifactPaths={artifactPaths}
        running={running}
        active={active}
        onInspectCalls={onClick}
      />
    );
  }

  const className = ["tool-activity-card", steps.length > 0 ? "has-steps" : "", active ? "active" : ""]
    .filter(Boolean).join(" ");

  return (
    <button type="button" className={className} onClick={onClick}>
      <div className="tool-activity-card-main">
        <div className="tool-activity-card-kicker-row">
          <span className="tool-activity-card-kicker">
            {badgeTone === "running" ? <ActivitySpinner size={12} /> : null}
            {kicker}
          </span>
          {preview ? <span className="tool-activity-card-preview">{preview}</span> : null}
          <ChevronRight size={13} className="tool-activity-card-chevron" aria-hidden="true" />
        </div>
        {!showTitle ? null : (
          <CountTitle title={title} count={count} running={badgeTone === "running"} secondaryLabel={secondaryLabel} />
        )}
        <ActivityStepTrail steps={steps} running={running} />
        <ActivityArtifactChips paths={artifactPaths} />
      </div>
    </button>
  );
}
