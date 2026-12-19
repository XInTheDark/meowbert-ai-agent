import { useCallback, useEffect, useState } from "react";
import type { TaskExecutionTarget } from "@meowbert/shared/task-execution-target";
import { useAppRuntime } from "../contexts/AppRuntimeContext";
import { platform as defaultPlatform } from "../desktop/platform";
import type { TaskAttachment } from "../lib/types";

function useOptionalAppRuntime() {
  try {
    const runtime = useAppRuntime();
    return {
      platform: runtime.platform ?? defaultPlatform,
      isDesktop: runtime.capabilities?.isDesktop ?? defaultPlatform.capabilities.isDesktop
    };
  } catch {
    return {
      platform: defaultPlatform,
      isDesktop: defaultPlatform.capabilities.isDesktop
    };
  }
}

export function useDesktopDeviceId(): string {
  const { platform, isDesktop } = useOptionalAppRuntime();
  const [deviceId, setDeviceId] = useState("");

  useEffect(() => {
    if (!isDesktop) {
      setDeviceId("");
      return;
    }
    let cancelled = false;
    void platform.getBootstrapData().then((data) => {
      if (!cancelled) {
        setDeviceId(data.localExecutionSettings.deviceId ?? "");
      }
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [isDesktop, platform]);

  return deviceId;
}

export function canAttachHostFolderForTarget(input: {
  isDesktop: boolean;
  currentDeviceId: string;
  executionTarget?: TaskExecutionTarget | null;
}): boolean {
  return (
    input.isDesktop
    && input.currentDeviceId.length > 0
    && input.executionTarget?.kind === "local"
    && input.executionTarget.deviceId === input.currentDeviceId
  );
}

export function useAttachHostFolderAction(input: {
  enabled: boolean;
  onAttach: (attachments: TaskAttachment[]) => void;
  onError?: (message: string) => void;
}): (() => Promise<void>) | undefined {
  const { platform } = useOptionalAppRuntime();
  const { enabled, onAttach, onError } = input;

  const pickAndAttach = useCallback(async () => {
    try {
      const picked = await platform.pickHostFolder();
      if (!picked) {
        return;
      }
      onAttach([{
        id: `host-folder:${picked.deviceId}:${picked.hostPath}`,
        kind: "host_folder",
        label: picked.name,
        content: picked.hostPath,
        deviceId: picked.deviceId,
        grantId: picked.grantId
      }]);
    } catch (error) {
      onError?.(error instanceof Error ? error.message : String(error));
    }
  }, [onAttach, onError, platform]);

  return enabled ? pickAndAttach : undefined;
}

export function useTaskHostFolderAttachment(input: {
  executionTarget?: TaskExecutionTarget | null;
  onAttach: (attachments: TaskAttachment[]) => void;
  onError?: (message: string) => void;
}): (() => Promise<void>) | undefined {
  const { isDesktop } = useOptionalAppRuntime();
  const currentDeviceId = useDesktopDeviceId();
  return useAttachHostFolderAction({
    enabled: canAttachHostFolderForTarget({
      isDesktop,
      currentDeviceId,
      executionTarget: input.executionTarget
    }),
    onAttach: input.onAttach,
    onError: input.onError
  });
}
