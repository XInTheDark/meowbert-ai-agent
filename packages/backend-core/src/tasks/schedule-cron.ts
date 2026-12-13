import { CronExpressionParser } from "cron-parser";

/** Returns the trimmed IANA timezone, or `fallback` when none is given; throws on an unknown zone. */
export function validateIanaTimezone(rawTimezone?: string | null, fallback = "UTC"): string {
  const candidate = rawTimezone?.trim();
  if (!candidate) {
    return fallback;
  }
  try {
    Intl.DateTimeFormat("en-US", { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    throw new Error(`Invalid timezone: ${candidate}`);
  }
}

export function assertFiveFieldCron(repeat: string): string {
  const normalized = repeat.trim().replace(/\s+/g, " ");
  const parts = normalized.split(" ");
  if (parts.length !== 5) {
    throw new Error("repeat must be a 5-field cron expression (minute hour day-of-month month day-of-week)");
  }
  return normalized;
}

export function computeNextCronRunAt(repeat: string, timezone: string, fromDate: Date): Date {
  const iterator = CronExpressionParser.parse(repeat, {
    tz: timezone,
    currentDate: fromDate
  });
  return iterator.next().toDate();
}

export function validateCronCadence(repeat: string, timezone: string): void {
  const iterator = CronExpressionParser.parse(repeat, {
    tz: timezone,
    currentDate: new Date()
  });
  const first = iterator.next().toDate();
  const second = iterator.next().toDate();
  const deltaSeconds = Math.floor((second.getTime() - first.getTime()) / 1000);
  if (deltaSeconds < 60) {
    throw new Error("repeat cadence must be at least 1 minute");
  }
}
