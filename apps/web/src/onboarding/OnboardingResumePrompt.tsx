import { OnboardingChecklist } from "./OnboardingChecklist";
import { OnboardingResolvedStep } from "./steps";

export function OnboardingResumePrompt(props: {
  steps: OnboardingResolvedStep[];
  resumeStepIndex: number;
  onResume: () => void;
  onRestart: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside
      className="onboarding-resume-prompt"
      style={{
        position: "fixed",
        right: "1rem",
        bottom: "var(--onboarding-prompt-bottom, 1rem)",
        width: "min(360px, calc(100vw - 2rem))",
        borderRadius: "0.85rem",
        border: "1px solid var(--border)",
        background: "var(--surface)",
        boxShadow: "var(--shadow-lg)",
        padding: "0.9rem",
        zIndex: 4000,
        display: "grid",
        gap: "0.75rem"
      }}
    >
      <div style={{ display: "grid", gap: "0.35rem" }}>
        <strong>Resume onboarding?</strong>
        <p style={{ margin: 0, color: "var(--text-muted)", fontSize: "0.86rem", lineHeight: 1.5 }}>
          You started the Meowbert tutorial. Continue where you left off, or restart from the beginning.
        </p>
      </div>
      <OnboardingChecklist steps={props.steps} currentIndex={props.resumeStepIndex} maxHeight="170px" />
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button className="btn primary" type="button" onClick={props.onResume}>
          Resume tutorial
        </button>
        <button className="btn ghost" type="button" onClick={props.onRestart}>
          Restart
        </button>
        <button className="btn ghost" type="button" onClick={props.onDismiss}>
          Dismiss
        </button>
      </div>
    </aside>
  );
}
