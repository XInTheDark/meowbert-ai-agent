import { DEFAULT_TASK_RESTRICTIONS, type TaskRestrictions } from "../../../task/taskRestrictions";
import type { TaskInputDraft } from "../../../task/taskInputDrafts";

function describeRestrictionsUnavailable(input: {
  hasSchedule: boolean;
  isInteractiveCanvasEnabled: boolean;
  isStandardWorkflow: boolean;
  isHostTarget: boolean;
}): string | null {
  if (input.hasSchedule) return "Not available for scheduled tasks.";
  if (input.isInteractiveCanvasEnabled) return "Not available for canvas tasks.";
  if (!input.isStandardWorkflow) return "Only available for standard tasks.";
  if (input.isHostTarget) return "Not available in Host mode.";
  return null;
}

/**
 * Which task modes apply to the draft. Quick mode and Incognito need a standard task; work on an
 * attached canvas needs the full sandbox, so it turns both off. Read-only and no-network need the
 * sandbox and a standard, unscheduled task.
 */
export function deriveComposerModes(draft: TaskInputDraft, isInteractiveCanvasEnabled: boolean, incognitoMode: boolean) {
  const isStandardWorkflow = draft.workflow.type === "standard";
  const quickMode = draft.quickMode && isStandardWorkflow;
  const hasSchedule = isStandardWorkflow && draft.taskParameters.schedule.type !== "standard";
  const isHostTarget = draft.executionTarget.kind === "local" && draft.executionTarget.mode === "host";
  const restrictionsDisabledReason = describeRestrictionsUnavailable({
    hasSchedule,
    isInteractiveCanvasEnabled,
    isStandardWorkflow,
    isHostTarget
  });
  const effectiveRestrictions: TaskRestrictions = restrictionsDisabledReason ? DEFAULT_TASK_RESTRICTIONS : draft.restrictions;

  return {
    isStandardWorkflow,
    quickMode,
    effectiveQuickMode: quickMode && !isInteractiveCanvasEnabled,
    hasSchedule,
    effectiveIncognitoMode: incognitoMode && isStandardWorkflow && !isInteractiveCanvasEnabled && !hasSchedule,
    restrictionsDisabledReason,
    effectiveRestrictions
  };
}

export type ComposerModes = ReturnType<typeof deriveComposerModes>;
