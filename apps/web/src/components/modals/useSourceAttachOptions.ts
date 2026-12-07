import { useCallback, useEffect, useState } from "react";
import type { SourceFileEntry, WorkspaceSourceSummary } from "../../sources/sourceTypes";
import { canUseWorkspaceSourceLiveSync } from "../../sources/sourceTypes";

export type SourceAttachFileMode = "copy" | "live_sync";

/**
 * How picked source items get attached: copied or live-synced, and the Google Workspace files
 * waiting for the reader to choose between a direct link and an Office copy.
 */
export function useSourceAttachOptions(source: WorkspaceSourceSummary | null) {
  const liveFoldersOnly = source?.liveFoldersOnly === true;
  const [fileMode, setFileMode] = useState<SourceAttachFileMode>(liveFoldersOnly ? "live_sync" : "copy");
  const [pendingGoogleWorkspaceEntries, setPendingGoogleWorkspaceEntries] = useState<SourceFileEntry[] | null>(null);

  const resetAttachOptions = useCallback(() => {
    setFileMode(source?.liveFoldersOnly ? "live_sync" : "copy");
    setPendingGoogleWorkspaceEntries(null);
  }, [source?.liveFoldersOnly]);

  return {
    fileMode,
    setFileMode,
    pendingGoogleWorkspaceEntries,
    setPendingGoogleWorkspaceEntries,
    liveFoldersOnly,
    supportsLiveSync: source?.supportsLiveSync === true,
    canUseLiveSync: source ? canUseWorkspaceSourceLiveSync(source) : false,
    resetAttachOptions
  };
}

export type SourceAttachOptions = ReturnType<typeof useSourceAttachOptions>;

/** Falls back to copying when the source can no longer live-sync (for example after losing write access). */
export function useLiveSyncFallback(options: SourceAttachOptions): void {
  const { canUseLiveSync, fileMode, setFileMode } = options;
  useEffect(() => {
    if (fileMode === "live_sync" && !canUseLiveSync) {
      setFileMode("copy");
    }
  }, [canUseLiveSync, fileMode]);
}
