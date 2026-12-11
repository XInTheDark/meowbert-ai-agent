import type { HistoryStepMeta } from "@meowbert/shared/memory-history";
import type { ServerRunState } from "../run-host/bootstrap.js";
import { ensureMemoryHistoryFolder, saveWorkspaceMemoryHistoryInBackground } from "./save.js";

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

// Edits made since the last save belong to no run, so they are saved before the run can change anything.
export async function saveMemoryHistoryBeforeRun(input: { workspaceId: string; projectId: string; title: string | null }): Promise<void> {
  await ensureMemoryHistoryFolder(input.workspaceId).catch((error) => {
    console.warn("[memory-history] Unable to prepare the history folder", error);
  });
  saveWorkspaceMemoryHistoryInBackground(input.workspaceId, {
    source: "outside",
    title: `Changes before “${input.title ?? "Untitled task"}” started`,
    projectId: input.projectId
  });
}

// After a task writes Memory, and when its run ends.
export function saveRunMemoryHistory(run: ServerRunState): void {
  if (run.snapshot.environment.workspace_memory_enabled !== true) return;
  saveWorkspaceMemoryHistoryInBackground(run.snapshot.task.workspace_id, runStepMeta(run));
}
