import type { HistoryStepMeta } from "@meowbert/shared/memory-history";
import type { SavedMemoryHistory } from "../memory/history-source.js";
import type { ServerRunState } from "../run-host/bootstrap.js";
import { saveWorkspaceMemoryHistoryInBackground } from "./save.js";

function runStepMeta(run: ServerRunState): HistoryStepMeta {
  const { job, snapshot } = run;
  const refresh = job.mode === "memory_synthesis";
  return {
    source: refresh ? "refresh" : "task",
    title: refresh ? "Memory refresh" : snapshot.task.title ?? "Untitled task",
    taskId: job.taskId,
    runId: job.runId,
    projectId: snapshot.environment.id,
    userId: job.selectionUserId ?? snapshot.task.initiator_user_id ?? null
  };
}

// The search index follows history: each save is followed by a sync from what it recorded, so the
// Memory folder is gone over once per save and not again for the index. A workspace without
// history has its folder watched instead. `indexRoot` is null when Memory search is not in use.
async function indexAfterSave(indexRoot: string | null, saved: SavedMemoryHistory | null, watchWithoutHistory: boolean): Promise<void> {
  if (!indexRoot) return;
  try {
    const { ensureWorkspaceMemoryWatcher, syncWorkspaceMemoryFromHistory } = await import("../memory/index.js");
    if (saved) await syncWorkspaceMemoryFromHistory(indexRoot, saved);
    else if (watchWithoutHistory) ensureWorkspaceMemoryWatcher(indexRoot);
  } catch (error) {
    console.warn(`[memory] Unable to sync the Memory index for ${indexRoot}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Coalesced run-start saves share one promise; only one index sync follows it.
const indexedSaves = new WeakSet<Promise<SavedMemoryHistory | null>>();

// Edits made since the last save belong to no run, so they are saved as the run starts. The run
// never waits for it: storage can be slow.
export function saveMemoryHistoryBeforeRun(input: { workspaceId: string; projectId: string; title: string | null; indexRoot: string | null }): void {
  const save = saveWorkspaceMemoryHistoryInBackground(input.workspaceId, {
    source: "outside",
    title: `Changes before “${input.title ?? "Untitled task"}” started`,
    projectId: input.projectId
  });
  if (!input.indexRoot || indexedSaves.has(save)) return;
  indexedSaves.add(save);
  void save.then((saved) => indexAfterSave(input.indexRoot, saved, true));
}

// A workspace whose files are on a device has no root here.
function runIndexRoot(run: ServerRunState): string | null {
  const { roots, embeddingFeatures } = run.bootstrap;
  return embeddingFeatures?.memorySearchEnabled && roots.workspaceRoot ? roots.workspaceRoot : null;
}

// After a task writes Memory, and when its run ends.
export function saveRunMemoryHistory(run: ServerRunState): void {
  if (run.snapshot.environment.workspace_memory_enabled !== true) return;
  // Without history the watcher started with the run picks up the change.
  void saveWorkspaceMemoryHistoryInBackground(run.snapshot.task.workspace_id, runStepMeta(run))
    .then((saved) => indexAfterSave(runIndexRoot(run), saved, false));
}
