import { useCallback, useEffect, useState } from "react";
import { ApiClient } from "../lib/api";
import { FlashMessage, UserProfile } from "../lib/types";
import {
  OnboardingProgressStatus,
  createOnboardingProgressRecord,
  isResumePromptDismissed,
  markResumePromptDismissed,
  readOnboardingProgress,
  writeOnboardingProgress
} from "./storage";
import { deriveOnboardingDecision } from "./state";

export function clampStepIndex(index: number, total: number): number {
  if (total <= 0) {
    return 0;
  }

  return Math.min(Math.max(0, index), total - 1);
}

export interface OnboardingTutorial {
  run: boolean;
  stepIndex: number;
  resumeStepIndex: number;
  hasInProgressTutorial: boolean;
  showResumePrompt: boolean;
  /** Moves the running tutorial to a step and saves it as the resume point. Returns the clamped index. */
  setTutorialStepIndex: (nextIndex: number) => number;
  startTutorial: () => void;
  resumeTutorial: () => void;
  pauseTutorial: (index: number) => void;
  completeTutorial: () => Promise<void>;
  dismissResumePrompt: () => void;
}

interface OnboardingTutorialInput {
  api: ApiClient;
  user: UserProfile | null;
  activeWorkspaceId: string;
  stepCount: number;
  deferAutoStart?: boolean;
  setFlash: (flash: FlashMessage | null) => void;
}

/**
 * Whether the tutorial runs, which step it is on and where it resumes. Progress is saved per user in local
 * storage, and finishing the tutorial is recorded on the server.
 */
export function useOnboardingTutorial(input: OnboardingTutorialInput): OnboardingTutorial {
  const { stepCount } = input;
  const [run, setRun] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [resumeStepIndex, setResumeStepIndex] = useState(0);
  const [hasInProgressTutorial, setHasInProgressTutorial] = useState(false);
  const [showResumePrompt, setShowResumePrompt] = useState(false);
  const userId = input.user?.id ?? null;
  const workspaceId = input.activeWorkspaceId || null;

  const dismissResumePrompt = useCallback(() => {
    if (userId) {
      markResumePromptDismissed(userId);
    }
    setShowResumePrompt(false);
  }, [userId]);

  const persistProgress = useCallback(
    (status: OnboardingProgressStatus, nextStepIndex: number, progressWorkspaceId: string | null) => {
      if (!userId) {
        return;
      }

      writeOnboardingProgress(
        userId,
        createOnboardingProgressRecord({
          status,
          stepIndex: nextStepIndex,
          lastWorkspaceId: progressWorkspaceId
        })
      );
    },
    [userId]
  );

  const setTutorialStepIndex = useCallback(
    (nextIndex: number) => {
      const clampedIndex = clampStepIndex(nextIndex, stepCount);
      setStepIndex(clampedIndex);
      setResumeStepIndex(clampedIndex);
      persistProgress("in_progress", clampedIndex, workspaceId);
      return clampedIndex;
    },
    [persistProgress, workspaceId, stepCount]
  );

  const startTutorial = useCallback(() => {
    const nextIndex = 0;
    setStepIndex(nextIndex);
    setResumeStepIndex(nextIndex);
    setHasInProgressTutorial(true);
    setShowResumePrompt(false);
    setRun(true);
    persistProgress("in_progress", nextIndex, workspaceId);
  }, [persistProgress, workspaceId]);

  const resumeTutorial = useCallback(() => {
    const nextIndex = clampStepIndex(resumeStepIndex, stepCount);
    setStepIndex(nextIndex);
    setHasInProgressTutorial(true);
    setShowResumePrompt(false);
    setRun(true);
    persistProgress("in_progress", nextIndex, workspaceId);
  }, [persistProgress, workspaceId, resumeStepIndex, stepCount]);

  const pauseTutorial = useCallback(
    (index: number) => {
      const pausedIndex = clampStepIndex(index, stepCount);
      setRun(false);
      setStepIndex(pausedIndex);
      setResumeStepIndex(pausedIndex);
      setHasInProgressTutorial(true);
      setShowResumePrompt(true);
      persistProgress("in_progress", pausedIndex, workspaceId);
    },
    [persistProgress, workspaceId, stepCount]
  );

  const { api, setFlash } = input;
  const completeTutorial = useCallback(async () => {
    const completedIndex = stepCount > 0 ? stepCount - 1 : 0;
    setRun(false);
    setShowResumePrompt(false);

    try {
      await api.post<{ onboardingCompletedAt: string }>("/api/auth/onboarding/complete", {});
      setHasInProgressTutorial(false);
      setResumeStepIndex(completedIndex);
      persistProgress("completed", completedIndex, workspaceId);
      setFlash({ tone: "success", text: "Tutorial completed. You can restart it from Help anytime." });
    } catch (err) {
      pauseTutorial(completedIndex);
      setFlash({
        tone: "error",
        text:
          err instanceof Error
            ? `Saved locally, but failed to sync completion: ${err.message}`
            : "Saved locally, but failed to sync completion."
      });
    }
  }, [pauseTutorial, persistProgress, workspaceId, api, setFlash, stepCount]);

  const userCompletedAt = input.user?.onboarding_completed_at ?? null;
  const { deferAutoStart } = input;
  // Loads the signed-in user's progress: completed users get no tutorial, others may resume or auto-start.
  useEffect(() => {
    const resetTutorial = () => {
      setRun(false);
      setStepIndex(0);
      setResumeStepIndex(0);
      setHasInProgressTutorial(false);
      setShowResumePrompt(false);
    };
    if (!userId) {
      resetTutorial();
      return;
    }

    if (userCompletedAt) {
      resetTutorial();
      persistProgress("completed", stepCount > 0 ? stepCount - 1 : 0, workspaceId);
      return;
    }

    const decision = deriveOnboardingDecision({
      serverCompletedAt: userCompletedAt,
      localProgress: readOnboardingProgress(userId),
      totalSteps: stepCount
    });

    setStepIndex(decision.initialStepIndex);
    setResumeStepIndex(decision.initialStepIndex);
    setHasInProgressTutorial(decision.shouldOfferResume);
    setShowResumePrompt(decision.shouldOfferResume && !isResumePromptDismissed(userId));

    if (decision.shouldAutoStart && !deferAutoStart) {
      setRun(true);
      persistProgress("in_progress", decision.initialStepIndex, workspaceId);
      return;
    }

    setRun(false);
    // The workspace only labels saved progress; switching workspaces must not reload or restart the tutorial.
  }, [persistProgress, deferAutoStart, userId, userCompletedAt, stepCount]);

  return {
    run,
    stepIndex,
    resumeStepIndex,
    hasInProgressTutorial,
    showResumePrompt,
    setTutorialStepIndex,
    startTutorial,
    resumeTutorial,
    pauseTutorial,
    completeTutorial,
    dismissResumePrompt
  };
}
