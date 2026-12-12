import {
  isHistoryStep,
  listHistorySteps,
  readHistoryStep,
  resolveMemoryHistoryTarget,
  type MemoryHistoryStep,
  type MemoryHistoryStepDetail,
  type MemoryHistoryUnavailable
} from "@meowbert/shared/memory-history";
import { query } from "../../lib/db.js";
import { memoryHistoryContext, memoryHistoryError } from "./context.js";
import { openMemoryHistory } from "./working-copy.js";
import { saveMemoryHistoryQuietly } from "./save.js";

const PAGE_SIZE = 50;

export async function getMemoryHistoryStatus(workspaceId: string): Promise<{ available: boolean; reason: MemoryHistoryUnavailable | null }> {
  const { unavailable } = await resolveMemoryHistoryTarget(memoryHistoryContext(), workspaceId);
  return { available: unavailable === null, reason: unavailable };
}

// Opening history saves anything changed since the last step first, such as edits made in Files.
export async function listMemoryHistory(workspaceId: string, input: { projectId: string | null; before: string | null }): Promise<{ steps: MemoryHistoryStep[]; hasMore: boolean }> {
  const target = await openMemoryHistory(workspaceId);
  if (!input.before) await saveMemoryHistoryQuietly(workspaceId, { source: "outside", title: "Other changes" });
  if (input.before && !(await isHistoryStep(target.repo, input.before))) throw memoryHistoryError("That point in history no longer exists.", 404);
  const steps = await listHistorySteps(target.repo, { projectId: input.projectId, before: input.before, limit: PAGE_SIZE + 1 });
  return { steps: await withUserNames(steps.slice(0, PAGE_SIZE)), hasMore: steps.length > PAGE_SIZE };
}

export async function getMemoryHistoryStep(workspaceId: string, stepId: string, projectId: string | null): Promise<MemoryHistoryStepDetail> {
  const target = await openMemoryHistory(workspaceId);
  const detail = await readHistoryStep(target.repo, stepId, projectId);
  if (!detail) throw memoryHistoryError("That point in history no longer exists.", 404);
  const [step] = await withUserNames([detail.step]);
  return { ...detail, step: step! };
}

export async function withUserNames<T extends { userId: string | null }>(steps: T[]): Promise<Array<T & { userName: string | null }>> {
  const ids = [...new Set(steps.map((step) => step.userId).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const result = await query<{ id: string; name: string }>(
      "SELECT id, COALESCE(NULLIF(display_name, ''), split_part(email, '@', 1)) AS name FROM users WHERE id::text = ANY($1::text[])",
      [ids]
    );
    for (const row of result.rows) names.set(row.id, row.name);
  }
  return steps.map((step) => ({ ...step, userName: step.userId ? names.get(step.userId) ?? null : null }));
}
