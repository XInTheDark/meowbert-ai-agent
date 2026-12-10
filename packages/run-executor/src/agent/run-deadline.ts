// The hard stop a run should plan around, shown to the agent in every tool result so it can pace
// its work instead of guessing how much time has passed.
export interface RunDeadline {
  deadlineAtMs: number;
  limitSeconds: number;
}

function positiveSeconds(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

// The task's time limit or a Timed task's cycle limit, whichever ends first.
export function resolveRunDeadline(input: {
  taskTimeLimitSeconds: number | null;
  taskDeadlineAt: string | null;
  cycleTimeoutSeconds: number | null;
  cycleDeadlineAtMs: number | null;
}): RunDeadline | null {
  const candidates: RunDeadline[] = [];
  const taskLimit = positiveSeconds(input.taskTimeLimitSeconds);
  const taskDeadlineAtMs = input.taskDeadlineAt ? Date.parse(input.taskDeadlineAt) : Number.NaN;
  if (taskLimit !== null && Number.isFinite(taskDeadlineAtMs)) {
    candidates.push({ deadlineAtMs: taskDeadlineAtMs, limitSeconds: taskLimit });
  }
  const cycleLimit = positiveSeconds(input.cycleTimeoutSeconds);
  if (cycleLimit !== null && input.cycleDeadlineAtMs !== null && Number.isFinite(input.cycleDeadlineAtMs)) {
    candidates.push({ deadlineAtMs: input.cycleDeadlineAtMs, limitSeconds: cycleLimit });
  }
  return candidates.reduce<RunDeadline | null>(
    (soonest, candidate) => (soonest === null || candidate.deadlineAtMs < soonest.deadlineAtMs ? candidate : soonest),
    null
  );
}

function formatMinutes(seconds: number): string {
  return String(Math.round(seconds / 6) / 10);
}

export function describeRunDeadline(deadline: RunDeadline, nowMs: number): string {
  const remainingSeconds = Math.min(deadline.limitSeconds, Math.max(0, (deadline.deadlineAtMs - nowMs) / 1000));
  const usedSeconds = deadline.limitSeconds - remainingSeconds;
  return `Time limit: ${formatMinutes(usedSeconds)} / ${formatMinutes(deadline.limitSeconds)} minutes used (${formatMinutes(remainingSeconds)}m remaining).`;
}
