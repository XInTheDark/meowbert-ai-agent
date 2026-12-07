import { useCallback, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { CallBackProps, Step } from "react-joyride";
import { FlashMessage } from "../lib/types";
import { OnboardingStepBody } from "./OnboardingStepBody";
import { OnboardingResolvedStep, findNextSectionStepIndex } from "./steps";
import { OnboardingTutorial, clampStepIndex } from "./useOnboardingTutorial";
import { OnboardingStepRouting } from "./useOnboardingStepRouting";

// The tour library loads only while a tour is running. Its callback values are plain strings,
// mirrored here so they need no import from it.
const STATUS = { FINISHED: "finished", SKIPPED: "skipped" } as const;
const EVENTS = { TARGET_NOT_FOUND: "error:target_not_found", STEP_AFTER: "step:after" } as const;
const ACTIONS = { PREV: "prev" } as const;

export interface OnboardingJoyride {
  joyrideSteps: Step[];
  handleJoyrideCallback: (data: CallBackProps) => void;
  /** Bumped to remount the tour when a step's target is missing, so it can bind again after the page settles. */
  joyrideMountNonce: number;
}

interface OnboardingJoyrideInput {
  steps: OnboardingResolvedStep[];
  tutorial: OnboardingTutorial;
  routing: OnboardingStepRouting;
  setFlash: (flash: FlashMessage | null) => void;
}

function useSkipSection(steps: OnboardingResolvedStep[], tutorial: OnboardingTutorial, routing: OnboardingStepRouting) {
  const { completeTutorial, setTutorialStepIndex } = tutorial;
  const { resolveBlockedStepIndex } = routing;
  return useCallback(
    (currentIndex: number) => {
      const nextIndex = findNextSectionStepIndex(steps, currentIndex);
      if (nextIndex >= steps.length) {
        void completeTutorial();
        return;
      }
      setTutorialStepIndex(resolveBlockedStepIndex(nextIndex));
    },
    [completeTutorial, resolveBlockedStepIndex, setTutorialStepIndex, steps]
  );
}

/** Turns the onboarding steps into tour steps and moves the tutorial along as the tour reports progress. */
export function useOnboardingJoyride(input: OnboardingJoyrideInput): OnboardingJoyride {
  const navigate = useNavigate();
  const location = useLocation();
  const { steps, setFlash } = input;
  const { completeTutorial, pauseTutorial, setTutorialStepIndex } = input.tutorial;
  const { preferredEnvironmentId, routeContext, resolveBlockedStepIndex } = input.routing;
  const [joyrideMountNonce, setJoyrideMountNonce] = useState(0);
  const lastTargetNotFoundKeyRef = useRef<string | null>(null);
  const skipSection = useSkipSection(steps, input.tutorial, input.routing);

  const joyrideSteps = useMemo<Step[]>(
    () =>
      steps.map((step, index) => ({
        target: step.targetSelector ?? "body",
        title: step.title,
        content: <OnboardingStepBody steps={steps} stepIndex={index} onSkipSection={() => skipSection(index)} />,
        placement: step.placement,
        disableBeacon: true,
        spotlightPadding: 8
      })),
    [skipSection, steps]
  );

  const handleJoyrideCallback = useCallback(
    (data: CallBackProps) => {
      const { action, index, status, type } = data;

      if (status === STATUS.FINISHED) {
        void completeTutorial();
        return;
      }

      if (status === STATUS.SKIPPED) {
        pauseTutorial(index);
        return;
      }

      const currentIndex = clampStepIndex(index, steps.length);
      const currentStep = steps[currentIndex];

      if (type === EVENTS.TARGET_NOT_FOUND) {
        const blockedIndex = resolveBlockedStepIndex(currentIndex);
        if (blockedIndex !== currentIndex) {
          setTutorialStepIndex(blockedIndex);
          setFlash({
            tone: "success",
            text: "Open a project first, or create one if you do not have one yet."
          });
          return;
        }

        const expectedPath = currentStep?.route(routeContext);
        if (expectedPath && location.pathname !== expectedPath) {
          navigate(expectedPath);
        }

        const retryKey = `${currentIndex}:${location.pathname}`;
        if (lastTargetNotFoundKeyRef.current !== retryKey) {
          lastTargetNotFoundKeyRef.current = retryKey;
          // Force one remount for this step/path so Joyride can rebind after route/layout updates.
          window.setTimeout(() => {
            setJoyrideMountNonce((value) => value + 1);
          }, 120);
        }
        return;
      }

      if (type !== EVENTS.STEP_AFTER) {
        return;
      }

      if (action !== ACTIONS.PREV && currentStep?.id === "create-project" && !preferredEnvironmentId) {
        setTutorialStepIndex(currentIndex);
        setFlash({
          tone: "success",
          text: "Open a project first, then click Next to continue."
        });
        return;
      }

      const delta = action === ACTIONS.PREV ? -1 : 1;
      const nextIndex = currentIndex + delta;

      if (nextIndex >= steps.length) {
        void completeTutorial();
        return;
      }

      const resolvedNextIndex = resolveBlockedStepIndex(nextIndex);
      setTutorialStepIndex(resolvedNextIndex);
      if (resolvedNextIndex !== nextIndex) {
        setFlash({
          tone: "success",
          text: "This step needs a project. Open one first, or create one if needed."
        });
      }
    },
    [
      completeTutorial,
      pauseTutorial,
      preferredEnvironmentId,
      routeContext,
      location.pathname,
      navigate,
      setFlash,
      resolveBlockedStepIndex,
      setTutorialStepIndex,
      steps
    ]
  );

  return { joyrideSteps, handleJoyrideCallback, joyrideMountNonce };
}
