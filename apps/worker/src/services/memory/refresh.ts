import { readMemorySyncStatus } from "./storage.js";
import type { MemorySyncStatus } from "./shared.js";
import { syncWorkspaceMemoryFromHistory, syncWorkspaceMemoryNow, syncWorkspaceMemoryOnce } from "./watcher.js";

// Brings a workspace's index up to date when asked to, rather than after a run's own history save:
// a search that found no index, a re-embed, files arriving after a run on a device.
//
// With Memory history on, a step is saved first and the index is synced from it, so the folder is
// gone over once, by git. Without history, or when the save fails, the folder is scanned.
export async function refreshWorkspaceMemoryIndex(input: {
  workspaceId: string;
  workspaceRoot: string;
  // Whether a workspace without history is watched from now on. A bulk job turns this off.
  watch?: boolean;
}): Promise<MemorySyncStatus> {
  // History pulls in storage tools, so it loads on first use.
  const { saveWorkspaceMemoryHistory } = await import("../memory-history/save.js");
  const saved = await saveWorkspaceMemoryHistory(input.workspaceId, { source: "outside", title: "Other changes" }).catch((error) => {
    console.warn(`[memory] Memory history is unavailable for workspace ${input.workspaceId}; scanning the folder instead: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  });

  if (saved) await syncWorkspaceMemoryFromHistory(input.workspaceRoot, saved);
  else if (input.watch === false) await syncWorkspaceMemoryOnce(input.workspaceRoot);
  else await syncWorkspaceMemoryNow(input.workspaceRoot);
  return readMemorySyncStatus(input.workspaceRoot);
}
