import { runGit, type HistoryRepo } from "./git.js";
import { MEMORY_HISTORY_MAX_AGE_DAYS, MEMORY_HISTORY_MAX_STEPS } from "./paths.js";
import { headCommit } from "./repo.js";
import { recommit } from "./replay.js";

const DAY_MS = 86_400_000;
// Trimming rewrites history, so wait for a batch of old steps, or for one that is a week overdue.
const TRIM_BATCH = 20;

export interface TrimLimits {
  now?: Date;
  maxSteps?: number;
  maxAgeDays?: number;
}

// Drops steps past the limits, keeping the newest step before the age limit so that point can
// still be restored. Returns true when history was rewritten. The caller holds the repo lock.
export async function trimHistory(repo: HistoryRepo, limits: TrimLimits = {}): Promise<boolean> {
  const head = await headCommit(repo);
  if (!head) return false;
  const { stdout } = await runGit(repo, ["log", "--format=%H %at", head]);
  const steps = stdout.trim().split("\n").map((line) => ({ id: line.split(" ")[0]!, at: Number(line.split(" ")[1]) * 1_000 }));
  const keep = stepsToKeep(steps, limits);
  const removable = steps.length - keep;
  const cutoff = (limits.now ?? new Date()).getTime() - (limits.maxAgeDays ?? MEMORY_HISTORY_MAX_AGE_DAYS) * DAY_MS;
  const overdue = steps[steps.length - 1]!.at < cutoff - 7 * DAY_MS;
  if (removable <= 0 || (removable < TRIM_BATCH && !overdue)) return false;
  await rewriteFrom(repo, steps[keep - 1]!.id, head);
  return true;
}

function stepsToKeep(steps: Array<{ at: number }>, limits: TrimLimits): number {
  const cutoff = (limits.now ?? new Date()).getTime() - (limits.maxAgeDays ?? MEMORY_HISTORY_MAX_AGE_DAYS) * DAY_MS;
  const recent = steps.filter((step) => step.at >= cutoff).length;
  return Math.max(1, Math.min(limits.maxSteps ?? MEMORY_HISTORY_MAX_STEPS, recent + 1, steps.length));
}

// Recreates the oldest kept step without a parent and every later step on top of it.
async function rewriteFrom(repo: HistoryRepo, oldest: string, head: string): Promise<void> {
  let parent = await recommit(repo, oldest, null);
  const { stdout } = await runGit(repo, ["rev-list", "--reverse", `${oldest}..${head}`]);
  for (const commit of stdout.split("\n").filter(Boolean)) parent = await recommit(repo, commit, parent);
  await runGit(repo, ["update-ref", "refs/heads/main", parent, head]);
  await runGit(repo, ["reflog", "expire", "--expire=now", "--all"]);
  await runGit(repo, ["gc", "--prune=now", "--quiet"]);
}
