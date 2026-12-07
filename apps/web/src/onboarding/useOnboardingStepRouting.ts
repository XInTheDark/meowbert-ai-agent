import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Environment } from "../lib/types";
import { OnboardingResolvedStep, OnboardingRouteContext, isOnStepRoute } from "./steps";
import { clampStepIndex } from "./useOnboardingTutorial";

export interface OnboardingStepRouting {
  /** The project steps run in: the open one, else the first active one. */
  preferredEnvironmentId: string | null;
  routeContext: OnboardingRouteContext;
  /** A step that needs a project falls back to the create-project step while there is none. */
  resolveBlockedStepIndex: (nextIndex: number) => number;
}

interface OnboardingStepRoutingInput {
  steps: OnboardingResolvedStep[];
  activeWorkspaceId: string;
  activeEnvironmentId: string | null;
  environments: Environment[];
  run: boolean;
  stepIndex: number;
  setTutorialStepIndex: (nextIndex: number) => number;
}

function usePreferredEnvironmentId(activeEnvironmentId: string | null, environments: Environment[]): string | null {
  return useMemo(() => {
    if (activeEnvironmentId) {
      return activeEnvironmentId;
    }

    return environments.find((environment) => environment.status === "active")?.id ?? null;
  }, [activeEnvironmentId, environments]);
}

/** While the tutorial runs, keeps the app on the current step's page. */
export function useOnboardingStepRouting(input: OnboardingStepRoutingInput): OnboardingStepRouting {
  const navigate = useNavigate();
  const location = useLocation();
  const { steps, activeWorkspaceId, run, stepIndex, setTutorialStepIndex } = input;
  const routedStepIndexRef = useRef<number | null>(null);
  const createEnvironmentStepIndex = useMemo(
    () => steps.findIndex((step) => step.id === "create-project"),
    [steps]
  );
  const preferredEnvironmentId = usePreferredEnvironmentId(input.activeEnvironmentId, input.environments);
  const routeContext = useMemo(
    () => ({
      workspaceId: activeWorkspaceId,
      environmentId: preferredEnvironmentId
    }),
    [preferredEnvironmentId, activeWorkspaceId]
  );

  const resolveBlockedStepIndex = useCallback(
    (nextIndex: number) => {
      const clampedIndex = clampStepIndex(nextIndex, steps.length);
      const nextStep = steps[clampedIndex];
      if (!nextStep) {
        return clampedIndex;
      }
      if (!nextStep.requiresEnvironment || preferredEnvironmentId) {
        return clampedIndex;
      }
      if (createEnvironmentStepIndex >= 0) {
        return createEnvironmentStepIndex;
      }
      return clampedIndex;
    },
    [createEnvironmentStepIndex, preferredEnvironmentId, steps]
  );

  useEffect(() => {
    if (!run || !activeWorkspaceId) {
      return;
    }

    const clampedIndex = clampStepIndex(stepIndex, steps.length);
    const currentIndex = resolveBlockedStepIndex(clampedIndex);
    if (currentIndex !== clampedIndex) {
      setTutorialStepIndex(currentIndex);
      return;
    }

    const currentStep = steps[currentIndex];
    if (!currentStep) {
      return;
    }

    // Once this step has routed, accept the page's own redirect instead of bouncing back to the step route.
    const expectedPath = currentStep.route(routeContext);
    const acceptNested = routedStepIndexRef.current === currentIndex;
    routedStepIndexRef.current = currentIndex;
    if (!isOnStepRoute(location.pathname, expectedPath, acceptNested)) {
      navigate(expectedPath);
    }
  }, [location.pathname, navigate, activeWorkspaceId, resolveBlockedStepIndex, routeContext, run, setTutorialStepIndex, stepIndex, steps]);

  return { preferredEnvironmentId, routeContext, resolveBlockedStepIndex };
}
