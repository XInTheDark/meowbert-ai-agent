import { ReactNode, createContext, useContext, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { ApiClient } from "../lib/api";
import { Environment, FlashMessage, UserProfile } from "../lib/types";
import { getOnboardingResolvedSteps, isOnStepRoute } from "./steps";
import { OnboardingResumePrompt } from "./OnboardingResumePrompt";
import { OnboardingTour } from "./OnboardingTour";
import { clampStepIndex, useOnboardingTutorial } from "./useOnboardingTutorial";
import { useOnboardingStepRouting } from "./useOnboardingStepRouting";
import { useOnboardingJoyride } from "./useOnboardingJoyride";

interface OnboardingManagerProps {
  api: ApiClient;
  user: UserProfile | null;
  activeWorkspaceId: string;
  activeEnvironmentId: string | null;
  environments: Environment[];
  setFlash: (flash: FlashMessage | null) => void;
  deferAutoStart?: boolean;
  children: ReactNode;
}

interface OnboardingContextValue {
  hasInProgressTutorial: boolean;
  isTutorialRunning: boolean;
  openTutorial: () => void;
  restartTutorial: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingManager(props: OnboardingManagerProps) {
  const location = useLocation();
  const steps = useMemo(() => getOnboardingResolvedSteps(), []);
  const tutorial = useOnboardingTutorial({
    api: props.api,
    user: props.user,
    activeWorkspaceId: props.activeWorkspaceId,
    stepCount: steps.length,
    deferAutoStart: props.deferAutoStart,
    setFlash: props.setFlash
  });
  const routing = useOnboardingStepRouting({
    steps,
    activeWorkspaceId: props.activeWorkspaceId,
    activeEnvironmentId: props.activeEnvironmentId,
    environments: props.environments,
    run: tutorial.run,
    stepIndex: tutorial.stepIndex,
    setTutorialStepIndex: tutorial.setTutorialStepIndex
  });
  const joyride = useOnboardingJoyride({ steps, tutorial, routing, setFlash: props.setFlash });

  const { hasInProgressTutorial, run, resumeTutorial, startTutorial } = tutorial;
  const contextValue = useMemo<OnboardingContextValue>(
    () => ({
      hasInProgressTutorial,
      isTutorialRunning: run,
      openTutorial: hasInProgressTutorial ? resumeTutorial : startTutorial,
      restartTutorial: startTutorial
    }),
    [hasInProgressTutorial, resumeTutorial, run, startTutorial]
  );

  // Hold the tooltip until the step's page is showing, so it never flashes over the previous page.
  const activeStep = steps[clampStepIndex(tutorial.stepIndex, steps.length)];
  const isActiveStepRouteReady = activeStep
    ? isOnStepRoute(location.pathname, activeStep.route(routing.routeContext), true)
    : false;
  // Only targeted steps need a remount to rebind their target after navigation; centered ones stay mounted.
  const joyrideKey = activeStep?.targetSelector
    ? `${location.pathname}:${joyride.joyrideMountNonce}`
    : `centered:${joyride.joyrideMountNonce}`;

  return (
    <OnboardingContext.Provider value={contextValue}>
      {props.children}

      {tutorial.showResumePrompt && !run ? (
        <OnboardingResumePrompt
          steps={steps}
          resumeStepIndex={tutorial.resumeStepIndex}
          onResume={resumeTutorial}
          onRestart={startTutorial}
          onDismiss={tutorial.dismissResumePrompt}
        />
      ) : null}

      {run ? (
        <OnboardingTour
          mountKey={joyrideKey}
          run={run && isActiveStepRouteReady}
          stepIndex={tutorial.stepIndex}
          steps={joyride.joyrideSteps}
          callback={joyride.handleJoyrideCallback}
        />
      ) : null}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding(): OnboardingContextValue {
  const context = useContext(OnboardingContext);
  if (!context) {
    throw new Error("useOnboarding must be used within OnboardingManager");
  }
  return context;
}
