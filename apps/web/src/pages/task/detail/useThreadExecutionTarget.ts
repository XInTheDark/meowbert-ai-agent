import { useCallback, useMemo, useRef, useState } from "react";
import { isBridgeTaskExecutionTarget, type TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { ApiClient } from "../../../lib/api";
import {
  formatBridgeControlTitle,
  resolveBridgeToggleTarget,
  useProjectExecutionTargets,
  type BridgeComposerControl
} from "../../../task/useProjectExecutionTargets";

function isHostExecutionTarget(target: TaskExecutionTarget | null | undefined): boolean {
  return target?.kind === "local" && target.mode === "host";
}

/**
 * Where a new thread runs and whether it is read-only. It inherits the parent task's target until
 * the bridge toggle overrides it; Host mode threads can never be read-only.
 */
export function useThreadExecutionTarget(input: {
  api: ApiClient;
  projectId: string | null;
  parentExecutionTarget?: TaskExecutionTarget | null;
}) {
  const [executionTargetOverride, setExecutionTargetOverride] = useState<TaskExecutionTarget | null>(null);
  const previousNonBridgeTargetRef = useRef<TaskExecutionTarget | null>(null);
  const effectiveExecutionTarget: TaskExecutionTarget = executionTargetOverride ?? input.parentExecutionTarget ?? { kind: "cloud" };
  const isHostTarget = isHostExecutionTarget(effectiveExecutionTarget);
  const [readOnly, setReadOnly] = useState(() => !isHostTarget);
  const effectiveReadOnly = isHostTarget ? false : readOnly;
  const isDesktop = typeof window !== "undefined" && Boolean(window.meowbertDesktop);
  const executionTargets = useProjectExecutionTargets(input.api, input.projectId, isDesktop);
  const isBridgeActive = isBridgeTaskExecutionTarget(effectiveExecutionTarget);

  const bridgeControl = useMemo<BridgeComposerControl | undefined>(() => {
    if (!isDesktop) return undefined;
    const canEnable = isBridgeActive || (executionTargets.enabled && executionTargets.devices.length > 0);
    if (!canEnable) return undefined;
    return {
      active: isBridgeActive,
      title: formatBridgeControlTitle({ active: isBridgeActive, target: effectiveExecutionTarget }),
      onToggle: () => {
        const nextTarget = resolveBridgeToggleTarget({
          currentTarget: effectiveExecutionTarget,
          previousNonBridgeTarget: previousNonBridgeTargetRef.current,
          targets: executionTargets,
          requireSandbox: effectiveReadOnly
        });
        if (!nextTarget) return;
        if (!isBridgeActive) {
          previousNonBridgeTargetRef.current = effectiveExecutionTarget;
        }
        setExecutionTargetOverride(nextTarget);
      }
    };
  }, [effectiveExecutionTarget, effectiveReadOnly, executionTargets, isBridgeActive, isDesktop]);

  /** Drops any override and re-derives read-only from the parent, for a newly opened composer. */
  const resetExecutionTarget = useCallback((parentExecutionTarget: TaskExecutionTarget | null | undefined) => {
    setExecutionTargetOverride(null);
    previousNonBridgeTargetRef.current = null;
    setReadOnly(!isHostExecutionTarget(parentExecutionTarget));
  }, []);

  return {
    executionTargetOverride,
    isHostTarget,
    readOnly: effectiveReadOnly,
    setReadOnly,
    bridgeControl,
    resetExecutionTarget
  };
}
