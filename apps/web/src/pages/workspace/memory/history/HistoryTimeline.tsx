import type { MemoryHistoryStep } from "@meowbert/shared/memory-history-types";
import { countText, dayLabel, stepTitle } from "../memoryText";

function stepSummary(step: MemoryHistoryStep): string {
  const time = new Date(step.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const parts = [
    step.files > 0 ? countText(step.files, "file") : null,
    step.records > 0 ? countText(step.records, "record") : null
  ].filter(Boolean).join(" and ");
  const kind = step.source === "task" ? "task, " : "";
  return `${time}, ${kind}${parts || "no changes here"}`;
}

export function HistoryTimeline(props: {
  steps: MemoryHistoryStep[];
  selectedId: string | null;
  userId: string | null;
  hasMore: boolean;
  onSelect: (id: string) => void;
  onLoadMore: () => void;
}) {
  let day = "";
  return (
    <nav className="memory-timeline" aria-label="Saved versions">
      {props.steps.map((step) => {
        const label = dayLabel(step.at);
        const heading = label === day ? null : <p className="memory-day">{label}</p>;
        day = label;
        return (
          <div key={step.id}>
            {heading}
            <button type="button" className={`memory-step${step.id === props.selectedId ? " active" : ""}`} onClick={() => props.onSelect(step.id)}>
              <strong>{stepTitle(step, props.userId)}</strong>
              <span>{stepSummary(step)}</span>
            </button>
          </div>
        );
      })}
      {props.hasMore ? <button type="button" className="btn ghost" onClick={props.onLoadMore}>Show older</button> : null}
    </nav>
  );
}
