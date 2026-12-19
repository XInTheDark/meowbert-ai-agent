import { parseHostFolderEntryPath } from "@meowbert/shared/host-folders";
import { useCallback, useRef } from "react";
import { useAppRuntime } from "../../../contexts/AppRuntimeContext";
import type { ApiClient } from "../../../lib/api";
import type { HostFolderLink, ProjectFileEntry } from "../../../lib/types";
import { useProjectExecutionTargets } from "../../../task/useProjectExecutionTargets";
import { stripContextPrefix } from "./contextPaths";

export function useProjectContextHostFolders(input: {
  api: ApiClient;
  projectId: string | null;
  entries: ProjectFileEntry[];
  loadEntries: (nextPath?: string) => Promise<void>;
}) {
  const { capabilities } = useAppRuntime();
  const executionTargets = useProjectExecutionTargets(input.api, input.projectId, capabilities.isDesktop);
  const revealRef = useRef<(link: HostFolderLink) => Promise<void>>(async () => undefined);

  const canAttachHostFolder = capabilities.isDesktop
    && executionTargets.enabled
    && executionTargets.currentDeviceId.length > 0
    && executionTargets.devices.some((device) => device.id === executionTargets.currentDeviceId);

  const canRevealHostFolder = useCallback((link: HostFolderLink | null | undefined): boolean => Boolean(
    link && capabilities.isDesktop && link.deviceId === executionTargets.currentDeviceId
  ), [capabilities.isDesktop, executionTargets.currentDeviceId]);

  const openDirectory = useCallback((relativePath: string) => {
    if (parseHostFolderEntryPath(relativePath)) {
      const hostFolder = input.entries.find((entry) => entry.relativePath === relativePath)?.hostFolder;
      if (canRevealHostFolder(hostFolder) && hostFolder) {
        void revealRef.current(hostFolder);
      }
      return;
    }
    void input.loadEntries(stripContextPrefix(relativePath));
  }, [canRevealHostFolder, input.entries, input.loadEntries]);

  return {
    canAttachHostFolder,
    canRevealHostFolder,
    openDirectory,
    setRevealHandler: (handler: (link: HostFolderLink) => Promise<void>) => {
      revealRef.current = handler;
    }
  };
}
