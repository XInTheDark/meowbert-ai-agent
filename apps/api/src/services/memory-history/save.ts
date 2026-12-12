import { resolveMemoryHistoryTarget, saveMemoryHistory, type HistoryStepMeta } from "@meowbert/shared/memory-history";
import { announceMemoryHistory } from "./announce.js";
import { memoryHistoryContext } from "./context.js";
import { ensureWorkingCopy } from "./working-copy.js";

// Saves a step after something done on the Memory page. The change itself already happened, so a
// failure here is logged rather than reported as a failed edit.
export async function saveMemoryHistoryQuietly(workspaceId: string, meta: HistoryStepMeta): Promise<void> {
  try {
    const context = memoryHistoryContext();
    const { target } = await resolveMemoryHistoryTarget(context, workspaceId);
    if (!target) return;
    await ensureWorkingCopy(target);
    const result = await saveMemoryHistory({ db: context.db, target, meta });
    if (result.status !== "unchanged") announceMemoryHistory(workspaceId);
  } catch (error) {
    console.warn(`Unable to save Memory history for workspace ${workspaceId}`, error);
  }
}
