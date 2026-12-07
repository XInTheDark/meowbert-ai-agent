import { Suspense, lazy } from "react";
import type { CallBackProps, Step } from "react-joyride";

// The tour library loads only while a tour is running.
const LazyJoyride = lazy(() => import("react-joyride"));

export function OnboardingTour(props: {
  mountKey: string;
  run: boolean;
  stepIndex: number;
  steps: Step[];
  callback: (data: CallBackProps) => void;
}) {
  return (
    <Suspense fallback={null}>
      <LazyJoyride
        key={props.mountKey}
        run={props.run}
        stepIndex={props.stepIndex}
        continuous
        showSkipButton
        showProgress
        disableScrolling={false}
        scrollToFirstStep
        steps={props.steps}
        callback={props.callback}
        locale={{
          back: "Back",
          close: "Close",
          last: "Finish",
          next: "Next",
          skip: "Pause"
        }}
        styles={{
          options: {
            zIndex: 5000,
            arrowColor: "var(--surface)",
            backgroundColor: "var(--surface)",
            primaryColor: "var(--brand-strong)",
            textColor: "var(--text)"
          },
          buttonNext: {
            borderRadius: 6
          },
          buttonBack: {
            color: "var(--text-muted)"
          }
        }}
      />
    </Suspense>
  );
}
