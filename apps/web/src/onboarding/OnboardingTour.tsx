import { Suspense, lazy } from "react";
import type { EventData, Step } from "react-joyride";

// The tour library loads only while a tour is running.
const LazyJoyride = lazy(() => import("react-joyride").then((module) => ({ default: module.Joyride })));

export function OnboardingTour(props: {
  mountKey: string;
  run: boolean;
  stepIndex: number;
  steps: Step[];
  callback: (data: EventData) => void;
}) {
  return (
    <Suspense fallback={null}>
      <LazyJoyride
        key={props.mountKey}
        run={props.run}
        stepIndex={props.stepIndex}
        continuous
        scrollToFirstStep
        steps={props.steps}
        onEvent={props.callback}
        locale={{
          back: "Back",
          close: "Close",
          last: "Finish",
          next: "Next",
          skip: "Pause"
        }}
        options={{
          buttons: ["back", "close", "skip", "primary"],
          showProgress: true,
          skipScroll: false,
          zIndex: 5000,
          arrowColor: "var(--surface)",
          backgroundColor: "var(--surface)",
          primaryColor: "var(--brand-strong)",
          textColor: "var(--text)"
        }}
        styles={{
          buttonPrimary: {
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
