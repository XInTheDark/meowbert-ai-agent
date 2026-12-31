import { useEffect, useRef } from "react";
import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import type { ProjectExecutionTargetsState } from "../../../task/useProjectExecutionTargets";

/**
 * In desktop Code workspaces, defaults a fresh draft's execution target to this computer
 * (preferring Host mode when enabled) unless the user explicitly switches back to Cloud.
 */
export function useCodeWorkspaceDefaultExecutionTarget(input: {
  enabled: boolean;
  projectId: string | null;
  target: TaskExecutionTarget;
  targets: ProjectExecutionTargetsState;
  onSelect: (target: TaskExecutionTarget) => void;
}): void {
  const { enabled, projectId, target, targets, onSelect } = input;
  const appliedProjectRef = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled || !projectId) {
      appliedProjectRef.current = null;
      return;
    }
    if (appliedProjectRef.current === projectId) return;
    if (!targets.enabled || targets.devices.length === 0) return;
    if (target.kind === "local") {
      appliedProjectRef.current = projectId;
      return;
    }
    const preferredDevice =
      targets.devices.find((device) => device.id === targets.currentDeviceId)
      ?? targets.devices[0];
    if (!preferredDevice) return;
    appliedProjectRef.current = projectId;
    onSelect({
      kind: "local",
      deviceId: preferredDevice.id,
      mode: preferredDevice.hostMode ? "host" : targets.defaultMode
    });
  }, [enabled, onSelect, projectId, target.kind, targets.currentDeviceId, targets.defaultMode, targets.devices, targets.enabled]);
}
