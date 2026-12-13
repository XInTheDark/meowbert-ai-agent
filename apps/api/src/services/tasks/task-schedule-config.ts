import {
  assertFiveFieldCron,
  computeNextCronRunAt,
  validateCronCadence,
  validateIanaTimezone
} from "@meowbert/backend-core/tasks/schedule-cron";

export interface TaskScheduleConfigInput {
  type: "standard" | "scheduled" | "infinite" | "timed";
  repeat?: string | null;
  timezone?: string | null;
  timeLimitSeconds?: number | null;
}

export interface ResolvedTaskScheduleConfig {
  mode: "scheduled" | "infinite";
  repeat: string | null;
  timezone: string;
  nextRunAt: string | null;
  runTimeoutSeconds: number | null;
  runDeadlineAt: string | null;
}

export function resolveTaskScheduleConfig(
  schedule: TaskScheduleConfigInput | null | undefined,
  options: {
    defaultTimezone?: string | null;
    now?: Date;
  } = {}
): ResolvedTaskScheduleConfig | null {
  if (!schedule || schedule.type === "standard") {
    return null;
  }

  const now = options.now ?? new Date();
  const defaultTimezone = validateIanaTimezone(options.defaultTimezone);
  const scheduleTimezone = validateIanaTimezone(schedule.timezone ?? defaultTimezone);

  if (schedule.type === "scheduled") {
    if (schedule.timeLimitSeconds) {
      throw new Error("timeLimitSeconds is not allowed for scheduled mode");
    }

    const repeat = assertFiveFieldCron(schedule.repeat ?? "");
    validateCronCadence(repeat, scheduleTimezone);
    return {
      mode: "scheduled",
      repeat,
      timezone: scheduleTimezone,
      nextRunAt: computeNextCronRunAt(repeat, scheduleTimezone, now).toISOString(),
      runTimeoutSeconds: null,
      runDeadlineAt: null
    };
  }

  if (schedule.type === "infinite") {
    if (schedule.repeat) {
      throw new Error("repeat is not allowed for infinite mode");
    }
    if (schedule.timeLimitSeconds) {
      throw new Error("timeLimitSeconds is not allowed for infinite mode");
    }

    return {
      mode: "infinite",
      repeat: null,
      timezone: scheduleTimezone,
      nextRunAt: null,
      runTimeoutSeconds: null,
      runDeadlineAt: null
    };
  }

  if (schedule.repeat) {
    throw new Error("repeat is not allowed for timed mode");
  }
  if (!schedule.timeLimitSeconds) {
    throw new Error("timeLimitSeconds is required for timed mode");
  }

  return {
    mode: "infinite",
    repeat: null,
    timezone: scheduleTimezone,
    nextRunAt: null,
    runTimeoutSeconds: schedule.timeLimitSeconds,
    runDeadlineAt: new Date(now.getTime() + schedule.timeLimitSeconds * 1000).toISOString()
  };
}
