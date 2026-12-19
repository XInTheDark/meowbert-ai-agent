import type { JSX } from "react";
import { LoaderCircle } from "lucide-react";

// Indicators for live task activity. Styled in styles/activity-indicators.css with compositor-only
// transform/opacity animations so they stay smooth without main-thread timers or repaints.

export function ActivitySpinner(props: { size: number; className?: string; label?: string }): JSX.Element {
  const className = ["activity-spinner", props.className].filter(Boolean).join(" ");
  return props.label
    ? <LoaderCircle size={props.size} className={className} role="img" aria-label={props.label} />
    : <LoaderCircle size={props.size} className={className} aria-hidden="true" />;
}

export function ActivityDots(props: { className: string }): JSX.Element {
  return (
    <span className={`activity-dots ${props.className}`} aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}
