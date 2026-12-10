import type { RunControl } from "./ports/run-control.js";

export interface TaskCancellationMonitor {
  signal: AbortSignal;
  // Stays active across interrupt-and-resume so an in-flight model stream can finish cleanly
  // without breaking upstream session caches; aborts immediately on explicit stop or supersession.
  modelAbortSignal: AbortSignal;
  assertNotCancelled: () => Promise<void>;
  stop: () => void;
}

type TaskCancellationReason = "explicit_cancel" | "interrupt_and_resume" | "newer_attempt" | "time_limit";

function resolveAbortError(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) {
    return new Error(reason.message);
  }
  if (typeof reason === "string" && reason.trim().length > 0) {
    return new Error(reason);
  }
  return new Error("TASK_CANCELLED");
}

export function startTaskCancellationMonitor(
  control: RunControl,
  options?: {
    timeLimitDeadlineAt?: string | null;
  }
): TaskCancellationMonitor {
  const controller = new AbortController();
  const modelController = new AbortController();
  let stopped = false;
  let knownCancelled = false;
  let cancellationReason: TaskCancellationReason | null = null;
  let deadlineTimer: NodeJS.Timeout | null = null;
  const timeLimitDeadlineAtMs =
    typeof options?.timeLimitDeadlineAt === "string" && options.timeLimitDeadlineAt.trim().length > 0
      ? new Date(options.timeLimitDeadlineAt).getTime()
      : null;

  const markCancelled = (reason: TaskCancellationReason): void => {
    const isHardCancel = reason !== "interrupt_and_resume";
    if (knownCancelled) {
      if (cancellationReason === "interrupt_and_resume" && isHardCancel) {
        cancellationReason = reason;
        if (!modelController.signal.aborted) {
          modelController.abort(new Error("TASK_CANCELLED"));
        }
      }
      return;
    }
    knownCancelled = true;
    cancellationReason = reason;
    if (!controller.signal.aborted) {
      controller.abort(new Error("TASK_CANCELLED"));
    }
    if (isHardCancel && !modelController.signal.aborted) {
      modelController.abort(new Error("TASK_CANCELLED"));
    }
  };

  const scheduleDeadlineAbort = (): void => {
    if (stopped || knownCancelled || timeLimitDeadlineAtMs === null || !Number.isFinite(timeLimitDeadlineAtMs)) {
      return;
    }

    deadlineTimer = setTimeout(() => {
      markCancelled("time_limit");
    }, Math.max(0, timeLimitDeadlineAtMs - Date.now()));
  };

  const assertNotCancelled = async (): Promise<void> => {
    if (knownCancelled || controller.signal.aborted) {
      throw resolveAbortError(controller.signal);
    }
    if (timeLimitDeadlineAtMs !== null && Number.isFinite(timeLimitDeadlineAtMs) && Date.now() >= timeLimitDeadlineAtMs) {
      markCancelled("time_limit");
      throw resolveAbortError(controller.signal);
    }
    const cancellation = await control.readCancellation();
    if (cancellation.cancelRequested) {
      markCancelled(cancellation.resumeAfterInterrupt ? "interrupt_and_resume" : "explicit_cancel");
      throw resolveAbortError(controller.signal);
    }
    if (!cancellation.latestAttempt) {
      markCancelled("newer_attempt");
      throw resolveAbortError(controller.signal);
    }
  };

  scheduleDeadlineAbort();
  const stopWatching = control.watchCancellation(markCancelled);

  return {
    signal: controller.signal,
    modelAbortSignal: modelController.signal,
    assertNotCancelled,
    stop: () => {
      stopped = true;
      stopWatching();
      if (deadlineTimer) {
        clearTimeout(deadlineTimer);
        deadlineTimer = null;
      }
    }
  };
}
