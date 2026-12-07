import { useCallback, useMemo, useRef } from "react";
import { isBridgeTaskExecutionTarget, type TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { ApiClient } from "../../../lib/api";
import {
  formatBridgeControlTitle,
  resolveBridgeToggleTarget,
  useProjectExecutionTargets,
  type BridgeComposerControl
} from "../../../task/useProjectExecutionTargets";
import type { ComposerModes } from "./composerModes";
import type { TaskComposerDraft } from "./useTaskComposerDraft";

/**
 * Where the new task runs (desktop only) and the composer's bridge toggle. Bridge mode needs a
 * standard, unscheduled task; turning it on remembers the previous target to return to.
 */
export function useComposerBridgeControl(input: {
  api: ApiClient;
  activeEnvironmentId: string | null;
  isDesktop: boolean;
  draft: TaskComposerDraft;
  modes: ComposerModes;
}) {
  const { isDesktop, modes } = input;
  const { currentDraft, updateDraft } = input.draft;
  const executionTarget = currentDraft.executionTarget;
  const executionTargets = useProjectExecutionTargets(input.api, input.activeEnvironmentId, isDesktop);
  const previousNonBridgeTargetRef = useRef<TaskExecutionTarget | null>(null);
  const isBridgeActive = isBridgeTaskExecutionTarget(executionTarget);
  const bridgeDisabledReason = !modes.isStandardWorkflow || modes.hasSchedule
    ? "Bridge mode supports standard tasks without workflows or schedules"
    : null;
  const requireSandboxForBridge = modes.effectiveRestrictions.readOnly || modes.effectiveRestrictions.networkDisabled;

  const bridgeControl = useMemo<BridgeComposerControl | undefined>(() => {
    if (!isDesktop) return undefined;
    const canEnable = isBridgeActive || (executionTargets.enabled && executionTargets.devices.length > 0);
    if (!canEnable) return undefined;
    return {
      active: isBridgeActive,
      disabled: Boolean(bridgeDisabledReason),
      title: formatBridgeControlTitle({ active: isBridgeActive, target: executionTarget, disabledReason: bridgeDisabledReason }),
      onToggle: () => {
        if (bridgeDisabledReason) return;
        const nextTarget = resolveBridgeToggleTarget({
          currentTarget: executionTarget,
          previousNonBridgeTarget: previousNonBridgeTargetRef.current,
          targets: executionTargets,
          requireSandbox: requireSandboxForBridge
        });
        if (!nextTarget) return;
        if (!isBridgeActive) {
          previousNonBridgeTargetRef.current = executionTarget;
        }
        updateDraft((draft) => ({
          ...draft,
          executionTarget: nextTarget,
          toolOptions: isBridgeTaskExecutionTarget(nextTarget) && draft.toolOptions.subtasks
            ? { ...draft.toolOptions, subtasks: false }
            : draft.toolOptions
        }));
      }
    };
  }, [bridgeDisabledReason, isDesktop, executionTarget, executionTargets, isBridgeActive, requireSandboxForBridge, updateDraft]);

  /** Picks a target from the execution selector, which also forgets the bridge's previous target. */
  const selectExecutionTarget = useCallback((nextTarget: TaskExecutionTarget) => {
    previousNonBridgeTargetRef.current = null;
    updateDraft((draft) => ({ ...draft, executionTarget: nextTarget }));
  }, [updateDraft]);

  return { executionTargets, bridgeControl, selectExecutionTarget };
}
