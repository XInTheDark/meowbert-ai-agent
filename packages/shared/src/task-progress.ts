// What the agent maintains with update_progress: one living Task Map that carries across turns.
// Updates patch only what changed (incrementally via upsertSteps/removeStepIds, or full reorder
// via steps) while preserving prior nodes unless reset is explicitly requested.

export type TaskProgressStepStatus = "done" | "active" | "pending" | "note";

export interface TaskProgressStep {
  id: string;
  title: string;
  status: TaskProgressStepStatus;
  note: string | null;
  parentId: string | null;
  refs: string[];
  turnMessageId: string | null;
}

export interface TaskProgress {
  goal: string | null;
  status: string | null;
  steps: TaskProgressStep[];
}

export interface TaskProgressStepPatch {
  id?: string | null;
  title: string;
  status: TaskProgressStepStatus;
  note: string | null;
  parentId?: string | null;
  refs?: string[] | null;
  turnMessageId?: string | null;
}

export interface TaskProgressUpdate {
  goal: string | null;
  status: string | null;
  steps?: TaskProgressStepPatch[] | null;
  upsertSteps?: TaskProgressStepPatch[] | null;
  removeStepIds?: string[] | null;
  reset?: boolean | null;
}

export interface TaskProgressUpdateContext {
  turnMessageId?: string | null;
}

export const TASK_PROGRESS_MAX_STEPS = 40;
const GOAL_MAX_CHARS = 140;
const STEP_MAX_CHARS = 140;
const STATUS_MAX_CHARS = 2000;
const NOTE_MAX_CHARS = 2000;
const ID_MAX_CHARS = 64;
const REF_MAX_CHARS = 240;
const MAX_REFS_PER_STEP = 12;
const STEP_STATUSES = new Set<string>(["done", "active", "pending", "note"]);

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
}

function toLine(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const line = value.replace(/\s+/g, " ").trim();
  return line ? truncate(line, maxChars) : null;
}

// Preserves natural prose, paragraph breaks, and markdown lists while trimming extra blank lines.
function toRichText(value: unknown, maxChars: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return normalized ? truncate(normalized, maxChars) : null;
}

function normalizeId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const slug = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return slug ? slug.slice(0, ID_MAX_CHARS) : null;
}

function slugFromTitle(title: string, usedIds: Set<string>): string {
  const base = normalizeId(title) ?? "node";
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const candidate = `${base.slice(0, ID_MAX_CHARS - 5)}-${suffix}`;
    if (!usedIds.has(candidate)) {
      usedIds.add(candidate);
      return candidate;
    }
  }
  return `${base.slice(0, ID_MAX_CHARS - 9)}-${Date.now().toString(36)}`;
}

function normalizeRefs(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const seen = new Set<string>();
  const refs: string[] = [];
  for (const item of value) {
    const line = toLine(item, REF_MAX_CHARS);
    if (line && !seen.has(line)) {
      seen.add(line);
      refs.push(line);
      if (refs.length >= MAX_REFS_PER_STEP) break;
    }
  }
  return refs;
}

function readParentId(raw: Record<string, unknown>): string | null | undefined {
  if ("parentId" in raw) return raw.parentId === null ? null : normalizeId(raw.parentId);
  if ("parent_id" in raw) return raw.parent_id === null ? null : normalizeId(raw.parent_id);
  return undefined;
}

function readTurnMessageId(raw: Record<string, unknown>): string | null | undefined {
  const value = "turnMessageId" in raw ? raw.turnMessageId : raw.turn_message_id;
  if (value === undefined) return undefined;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function normalizeStepPatch(value: unknown): TaskProgressStepPatch | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const title = toLine(raw.title, STEP_MAX_CHARS);
  if (!title || typeof raw.status !== "string" || !STEP_STATUSES.has(raw.status)) return null;
  return {
    id: normalizeId(raw.id),
    title,
    status: raw.status as TaskProgressStepStatus,
    note: toRichText(raw.note, NOTE_MAX_CHARS),
    parentId: readParentId(raw),
    refs: raw.refs === null ? null : normalizeRefs(raw.refs) ?? undefined,
    turnMessageId: readTurnMessageId(raw)
  };
}

function finalizeStepHierarchy(steps: TaskProgressStep[]): TaskProgressStep[] {
  const capped = steps.slice(0, TASK_PROGRESS_MAX_STEPS);
  const byId = new Map(capped.map((step) => [step.id, step]));
  return capped.map((step) => {
    if (!step.parentId || step.parentId === step.id) {
      return step.parentId ? { ...step, parentId: null } : step;
    }
    const parent = byId.get(step.parentId);
    // Keep the tree at most two levels deep (top-level sections + children) and prevent cycles.
    if (!parent || parent.parentId !== null) {
      return { ...step, parentId: null };
    }
    return step;
  });
}

function normalizeStoredSteps(value: unknown): TaskProgressStep[] {
  if (!Array.isArray(value)) return [];
  const usedIds = new Set<string>();
  const steps: TaskProgressStep[] = [];
  for (const item of value.slice(0, TASK_PROGRESS_MAX_STEPS)) {
    const patch = normalizeStepPatch(item);
    if (!patch) continue;
    const id = patch.id && !usedIds.has(patch.id)
      ? (usedIds.add(patch.id), patch.id)
      : slugFromTitle(patch.title, usedIds);
    steps.push({
      id,
      title: patch.title,
      status: patch.status,
      note: patch.note,
      parentId: patch.parentId ?? null,
      refs: patch.refs ?? [],
      turnMessageId: patch.turnMessageId ?? null
    });
  }
  return finalizeStepHierarchy(steps);
}

export function normalizeTaskProgress(value: unknown): TaskProgress | null {
  if (!value || typeof value !== "object") return null;
  const { goal, status, steps } = value as { goal?: unknown; status?: unknown; steps?: unknown };
  const progress: TaskProgress = {
    goal: toLine(goal, GOAL_MAX_CHARS),
    status: toRichText(status, STATUS_MAX_CHARS),
    steps: normalizeStoredSteps(steps)
  };
  return progress.goal || progress.status || progress.steps.length > 0 ? progress : null;
}

export function isEmptyTaskProgressUpdate(update: TaskProgressUpdate): boolean {
  return update.goal === null
    && update.status === null
    && (update.steps === null || update.steps === undefined)
    && (update.upsertSteps === null || update.upsertSteps === undefined)
    && (update.removeStepIds === null || update.removeStepIds === undefined)
    && update.reset !== true;
}

function matchPreviousStep(
  patch: TaskProgressStepPatch,
  byId: Map<string, TaskProgressStep>,
  byTitle: Map<string, TaskProgressStep>
): TaskProgressStep | undefined {
  if (patch.id && byId.has(patch.id)) return byId.get(patch.id);
  return byTitle.get(patch.title.toLowerCase());
}

function mergeStepWithPrevious(
  patch: TaskProgressStepPatch,
  previous: TaskProgressStep | undefined,
  usedIds: Set<string>,
  turnMessageId: string | null
): TaskProgressStep {
  const preferredId = patch.id ?? previous?.id ?? null;
  const id = preferredId && !usedIds.has(preferredId)
    ? (usedIds.add(preferredId), preferredId)
    : slugFromTitle(patch.title, usedIds);
  const note = patch.note ?? previous?.note ?? null;
  const parentId = patch.parentId !== undefined ? patch.parentId : (previous?.parentId ?? null);
  const refs = patch.refs !== undefined && patch.refs !== null ? patch.refs : (previous?.refs ?? []);
  const touched = !previous || previous.status !== patch.status || previous.note !== note || previous.title !== patch.title;
  const anchor = patch.turnMessageId ?? (touched && turnMessageId ? turnMessageId : previous?.turnMessageId ?? turnMessageId);
  return { id, title: patch.title, status: patch.status, note, parentId, refs, turnMessageId: anchor };
}

function applyFullStepList(
  previousSteps: TaskProgressStep[],
  patches: TaskProgressStepPatch[],
  turnMessageId: string | null
): TaskProgressStep[] {
  const byId = new Map(previousSteps.map((step) => [step.id, step]));
  const byTitle = new Map(previousSteps.map((step) => [step.title.toLowerCase(), step]));
  const usedIds = new Set<string>();
  return patches.slice(0, TASK_PROGRESS_MAX_STEPS).map((patch) =>
    mergeStepWithPrevious(patch, matchPreviousStep(patch, byId, byTitle), usedIds, turnMessageId)
  );
}

function applyUpsertSteps(
  currentSteps: TaskProgressStep[],
  patches: TaskProgressStepPatch[],
  turnMessageId: string | null
): TaskProgressStep[] {
  const next = [...currentSteps];
  const usedIds = new Set(next.map((step) => step.id));
  for (const patch of patches) {
    const matchIndex = next.findIndex((step) =>
      (patch.id && step.id === patch.id) || step.title.toLowerCase() === patch.title.toLowerCase()
    );
    if (matchIndex >= 0) {
      const existing = next[matchIndex];
      const merged = mergeStepWithPrevious(
        { ...patch, id: existing.id },
        existing,
        new Set([...usedIds].filter((id) => id !== existing.id)),
        turnMessageId
      );
      next[matchIndex] = merged;
    } else if (next.length < TASK_PROGRESS_MAX_STEPS) {
      next.push(mergeStepWithPrevious(patch, undefined, usedIds, turnMessageId));
    }
  }
  return next;
}

// One persistent Task Map carries across turns. Updating the goal refines the map's title without
// wiping prior nodes; only reset: true clears the existing map.
export function applyTaskProgressUpdate(
  current: TaskProgress | null,
  update: TaskProgressUpdate,
  context?: TaskProgressUpdateContext
): TaskProgress | null {
  const base = update.reset === true ? null : current;
  const turnMessageId = context?.turnMessageId ?? null;
  const goal = toLine(update.goal, GOAL_MAX_CHARS);
  const status = toRichText(update.status, STATUS_MAX_CHARS);

  let steps = base?.steps ? [...base.steps] : [];
  if (Array.isArray(update.steps)) {
    const patches = update.steps.map(normalizeStepPatch).filter((step): step is TaskProgressStepPatch => step !== null);
    steps = applyFullStepList(base?.steps ?? [], patches, turnMessageId);
  }
  if (Array.isArray(update.upsertSteps) && update.upsertSteps.length > 0) {
    const patches = update.upsertSteps.map(normalizeStepPatch).filter((step): step is TaskProgressStepPatch => step !== null);
    steps = applyUpsertSteps(steps, patches, turnMessageId);
  }
  if (Array.isArray(update.removeStepIds) && update.removeStepIds.length > 0) {
    const removed = new Set(update.removeStepIds.map(normalizeId).filter((id): id is string => id !== null));
    steps = steps.filter((step) => !removed.has(step.id));
  }

  return normalizeTaskProgress({
    goal: goal ?? base?.goal ?? null,
    status: status ?? base?.status ?? null,
    steps: finalizeStepHierarchy(steps)
  });
}
