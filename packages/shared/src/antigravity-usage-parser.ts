import type {
  AntigravityCredentialUsageResult,
  AntigravityUsageBucket,
  AntigravityUsageGroup
} from "./antigravity.js";
import { isUnstartedAntigravityWindow, knownAntigravityWindowHours } from "./antigravity-rotation.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function readFiniteNumber(record: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function readBoolean(record: Record<string, unknown>, keys: readonly string[]): boolean | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "boolean") return value;
  }
  return null;
}

function readNestedQuota(record: Record<string, unknown>): Record<string, unknown> | null {
  if (isRecord(record.quotaInfo)) return record.quotaInfo;
  if (isRecord(record.quota_info)) return record.quota_info;
  return null;
}

function clampPercent(value: number): number {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

interface RemainingReading {
  percent: number;
  isFull: boolean;
}

function readRemainingReading(record: Record<string, unknown>): RemainingReading | null {
  const fraction = readFiniteNumber(record, ["remaining_fraction", "remainingFraction", "remaining"]);
  if (fraction !== null) {
    const pct = fraction <= 1 ? fraction * 100 : fraction;
    return { percent: clampPercent(pct), isFull: pct >= 100 };
  }
  const directPercent = readFiniteNumber(record, [
    "remaining_percent",
    "remainingPercent",
    "remaining_percentage",
    "remainingPercentage",
    "percent_remaining",
    "percentRemaining",
    "percentage",
    "percent"
  ]);
  if (directPercent !== null) {
    return { percent: clampPercent(directPercent), isFull: directPercent >= 100 };
  }
  const usedFraction = readFiniteNumber(record, ["used_fraction", "usedFraction"]);
  if (usedFraction !== null) {
    const usedPct = usedFraction <= 1 ? usedFraction * 100 : usedFraction;
    return { percent: clampPercent(100 - usedPct), isFull: usedPct <= 0 };
  }
  const usedPercent = readFiniteNumber(record, [
    "used_percent",
    "usedPercent",
    "used_percentage",
    "usedPercentage"
  ]);
  if (usedPercent !== null) {
    return { percent: clampPercent(100 - usedPercent), isFull: usedPercent <= 0 };
  }
  const nestedQuota = readNestedQuota(record);
  return nestedQuota ? readRemainingReading(nestedQuota) : null;
}

function isExplicitlyUnstarted(record: Record<string, unknown>): boolean {
  const started = readBoolean(record, [
    "window_started",
    "windowStarted",
    "is_started",
    "isStarted",
    "started",
    "is_active",
    "isActive"
  ]);
  if (started === false) return true;
  const nestedQuota = readNestedQuota(record);
  return nestedQuota ? isExplicitlyUnstarted(nestedQuota) : false;
}

function readResetTime(record: Record<string, unknown>): string | null {
  const direct = readString(record, [
    "reset_time",
    "resetTime",
    "resets_at",
    "resetsAt",
    "resetAt",
    "reset_at",
    "reset_in",
    "resetIn"
  ]);
  if (direct) return direct;
  const nestedQuota = readNestedQuota(record);
  return nestedQuota ? readResetTime(nestedQuota) : null;
}

function normalizeResetTime(input: {
  entry: Record<string, unknown>;
  remaining: RemainingReading | null;
  resetTime: string | null;
  windowHours: number | null;
  now: number;
}): string | null {
  const { entry, remaining, resetTime, windowHours, now } = input;
  if (!resetTime) return null;
  if (isExplicitlyUnstarted(entry)) return null;
  const parsed = Date.parse(resetTime);
  if (Number.isFinite(parsed) && parsed <= 0) return null;
  if (
    remaining?.isFull &&
    isUnstartedAntigravityWindow({
      remainingPercent: remaining.percent,
      resetTime,
      windowHours,
      now
    })
  ) {
    return null;
  }
  return resetTime;
}

function formatWindowLabel(raw: string): string {
  const lower = raw.toLowerCase();
  if (/5[\s_-]*h|five[\s_-]*hour/.test(lower)) {
    return "5-hour";
  }
  if (lower.includes("weekly") || lower.includes("7d") || lower.includes("1w") || lower.includes("week")) {
    return "Weekly";
  }
  if (lower.includes("daily") || lower.includes("24h") || lower.includes("1d") || lower.includes("day")) {
    return "Daily";
  }
  if (lower.includes("monthly") || lower.includes("30d") || lower.includes("month")) {
    return "Monthly";
  }
  return raw;
}

function parseBucket(entry: Record<string, unknown>, index: number, now: number): AntigravityUsageBucket {
  const id = readString(entry, ["id", "bucket_id", "bucketId", "window", "name"]) ?? `bucket-${index + 1}`;
  const window = readString(entry, ["window", "window_type", "windowType", "period"]) ?? null;
  const rawLabel = readString(entry, ["display_name", "displayName", "label", "title", "name"]) ?? window ?? id;
  const label = formatWindowLabel(rawLabel);
  const remaining = readRemainingReading(entry);
  const windowHours = knownAntigravityWindowHours({ id, label, window });
  return {
    id,
    label,
    window,
    remainingPercent: remaining?.percent ?? null,
    resetTime: normalizeResetTime({ entry, remaining, resetTime: readResetTime(entry), windowHours, now })
  };
}

function extractModelsFromGroup(
  entry: Record<string, unknown>,
  now: number
): { names: string[]; minPercent: number | null; earliestReset: string | null } {
  const rawModels = Array.isArray(entry.models) ? entry.models : [];
  const names: string[] = [];
  let minPercent: number | null = null;
  let earliestReset: string | null = null;

  for (const item of rawModels) {
    if (typeof item === "string" && item.trim()) {
      names.push(item.trim());
      continue;
    }
    if (!isRecord(item)) continue;
    const name = readString(item, ["display_name", "displayName", "label", "name", "model", "id"]);
    if (name) names.push(name);
    const remaining = readRemainingReading(item);
    if (remaining !== null && (minPercent === null || remaining.percent < minPercent)) {
      minPercent = remaining.percent;
    }
    const reset = normalizeResetTime({ entry: item, remaining, resetTime: readResetTime(item), windowHours: null, now });
    if (reset && (!earliestReset || reset < earliestReset)) {
      earliestReset = reset;
    }
  }

  return { names, minPercent, earliestReset };
}

function parseGroup(entry: Record<string, unknown>, index: number, now: number): AntigravityUsageGroup {
  const name = readString(entry, ["display_name", "displayName", "name", "label", "title"]) ?? `Group ${index + 1}`;
  const rawBuckets = [entry.buckets, entry.windows, entry.limits, entry.quotas].find(Array.isArray) ?? [];
  const buckets = rawBuckets.filter(isRecord).map((bucket, idx) => parseBucket(bucket, idx, now));
  const modelSummary = extractModelsFromGroup(entry, now);
  const directRemaining = readRemainingReading(entry);
  const directReset = normalizeResetTime({
    entry,
    remaining: directRemaining,
    resetTime: readResetTime(entry),
    windowHours: null,
    now
  });

  return {
    name,
    remainingPercent: directRemaining?.percent ?? modelSummary.minPercent,
    resetTime: directReset ?? modelSummary.earliestReset,
    buckets,
    models: modelSummary.names,
    raw: entry
  };
}

function findGroupsArray(parsed: Record<string, unknown>): unknown[] {
  const command = isRecord(parsed.command) ? parsed.command : null;
  const commandData = command && isRecord(command.data) ? command.data : null;
  const response = isRecord(parsed.response) ? parsed.response : null;
  const data = isRecord(parsed.data) ? parsed.data : null;
  const candidates = [
    commandData?.groups,
    commandData?.quota_groups,
    commandData?.quotaGroups,
    response?.groups,
    data?.groups,
    parsed.groups
  ];
  return candidates.find(Array.isArray) ?? [];
}

function findCreditsRemaining(parsed: Record<string, unknown>): number | null {
  const containers = [
    isRecord(parsed.command) && isRecord(parsed.command.data) ? parsed.command.data : null,
    isRecord(parsed.response) ? parsed.response : null,
    isRecord(parsed.data) ? parsed.data : null,
    parsed
  ].filter((c): c is Record<string, unknown> => c !== null);

  for (const container of containers) {
    const direct = readFiniteNumber(container, [
      "credits_remaining",
      "creditsRemaining",
      "available_credits",
      "availableCredits",
      "remaining_credits",
      "remainingCredits"
    ]);
    if (direct !== null) return direct;
    if (isRecord(container.credits)) {
      const nested = readFiniteNumber(container.credits, ["remaining", "available", "balance"]);
      if (nested !== null) return nested;
    }
  }
  return null;
}

export function parseAntigravityUsageOutput(stdout: string, now = Date.now()): AntigravityCredentialUsageResult {
  const trimmed = stdout.trim();
  if (!trimmed) {
    throw new Error("Antigravity usage command returned empty output.");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const lines = trimmed.split("\n").map((line) => line.trim()).filter(Boolean);
    let lastValid: Record<string, unknown> | null = null;
    for (const line of lines) {
      try {
        const candidate = JSON.parse(line);
        if (isRecord(candidate)) lastValid = candidate;
      } catch {
        // Ignore non-JSON log lines.
      }
    }
    if (!lastValid) {
      throw new Error("Failed to parse JSON from Antigravity usage output.");
    }
    parsed = lastValid;
  }

  if (!isRecord(parsed)) {
    throw new Error("Unexpected Antigravity usage payload.");
  }

  const groups = findGroupsArray(parsed)
    .filter(isRecord)
    .map((entry, idx) => parseGroup(entry, idx, now));
  const creditsRemaining = findCreditsRemaining(parsed);

  return {
    groups,
    ...(creditsRemaining !== null ? { creditsRemaining } : {}),
    raw: parsed
  };
}
