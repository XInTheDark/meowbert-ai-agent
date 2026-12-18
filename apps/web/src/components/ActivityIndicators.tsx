import type { JSX } from "react";
import { LoaderCircle } from "lucide-react";
import { useActivityClock } from "../hooks/useActivityClock";

// Indicators for work that can last as long as a task runs. They step from the shared activity clock
// instead of running an infinite CSS animation; see useActivityClock.

export function ActivitySpinner(props: { size: number; className?: string; label?: string }): JSX.Element {
  useActivityClock();
  const className = ["activity-spinner", props.className].filter(Boolean).join(" ");
  return props.label
    ? <LoaderCircle size={props.size} className={className} role="img" aria-label={props.label} />
    : <LoaderCircle size={props.size} className={className} aria-hidden="true" />;
}

export function ActivityDots(props: { className: string }): JSX.Element {
  useActivityClock();
  return (
    <span className={`activity-dots ${props.className}`} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
