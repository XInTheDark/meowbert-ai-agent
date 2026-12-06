import {
  toSafeInteger,
  type ModelUsageCounts,
  type PlatformUsageBilling,
  type PlatformUsageCost
} from "@meowbert/shared";
import { query } from "../../lib/db.js";
import { platformUsageRecorder } from "./platform-usage.js";

interface UsageLimit {
  weightedTokens: number;
  durationDays: number;
}

function normalizeUsageLimits(value: unknown): UsageLimit[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const byDuration = new Map<number, number>();
  for (const entry of value) {
    if (!entry || typeof entry !== "object") {
      continue;
    }

    const candidate = entry as { weightedTokens?: unknown; durationDays?: unknown };
    const weightedTokens = toSafeInteger(candidate.weightedTokens as string | number | null | undefined);
    const durationDays = toSafeInteger(candidate.durationDays as string | number | null | undefined);
    if (weightedTokens <= 0 || durationDays <= 0) {
      continue;
    }

    byDuration.set(durationDays, (byDuration.get(durationDays) ?? 0) + weightedTokens);
  }

  return Array.from(byDuration.entries()).map(([durationDays, weightedTokens]) => ({ durationDays, weightedTokens }));
}

export async function computeEstimatedCostUsageForModel(
  input: ModelUsageCounts & { model: string }
): Promise<PlatformUsageCost> {
  const { model, ...counts } = input;
  return platformUsageRecorder.computeCost(model, counts);
}

// A plan's monthly quota counts as a 30-day limit when the plan sets no limits of its own, so a
// user with no limits here has no quota at all.
async function loadUserUsageLimits(userId: string): Promise<UsageLimit[]> {
  const plans = await query<{ usage_limits_json: unknown; monthly_token_quota: string }>(
    `SELECT sp.usage_limits_json,
            sp.monthly_token_quota::text
       FROM subscription_plans sp
      WHERE sp.is_active = true
        AND (
          sp.is_default = true
          OR sp.id IN (SELECT usp.plan_id FROM user_subscription_plans usp WHERE usp.user_id = $1)
        )`,
    [userId]
  );

  return normalizeUsageLimits(plans.rows.flatMap((row) => {
    const limits = normalizeUsageLimits(row.usage_limits_json);
    if (limits.length > 0) {
      return limits;
    }

    const legacyQuota = toSafeInteger(row.monthly_token_quota);
    return legacyQuota > 0 ? [{ weightedTokens: legacyQuota, durationDays: 30 }] : [];
  }));
}

// Usage inside each limit's rolling window, in the order of `limits`. This runs before every model
// request, so one scan of the longest window sums every shorter one too.
async function loadRollingUsage(userId: string, limits: UsageLimit[], now: Date): Promise<number[]> {
  const windowStarts = limits.map((limit) => new Date(now.getTime() - limit.durationDays * 24 * 60 * 60 * 1000));
  const earliestStart = new Date(Math.min(...windowStarts.map((start) => start.getTime())));
  const totals = windowStarts.map((_, index) =>
    `COALESCE(SUM(weighted_tokens) FILTER (WHERE occurred_at >= $${index + 4}::timestamptz), 0)::text AS total_${index}`);
  const usage = await query<Record<string, string>>(
    `SELECT ${totals.join(", ")}
       FROM user_token_usage_events
      WHERE user_id = $1
        AND provider_kind = 'platform'
        AND occurred_at >= $2::timestamptz
        AND occurred_at < $3::timestamptz`,
    [userId, earliestStart.toISOString(), now.toISOString(), ...windowStarts.map((start) => start.toISOString())]
  );
  return windowStarts.map((_, index) => toSafeInteger(usage.rows[0]?.[`total_${index}`]));
}

// The limit the user is closest to, or null when no limit applies to them.
export async function getUserMonthlySubscriptionQuotaStatus(userId: string): Promise<{
  used: number;
  limit: number;
  exceeded: boolean;
} | null> {
  const usageLimits = await loadUserUsageLimits(userId);
  if (usageLimits.length === 0) {
    return null;
  }

  const rollingUsed = await loadRollingUsage(userId, usageLimits, new Date());
  const statuses = usageLimits.map((usageLimit, index) => ({
    used: rollingUsed[index],
    limit: usageLimit.weightedTokens,
    exceeded: rollingUsed[index] >= usageLimit.weightedTokens
  }));
  return statuses.reduce((closest, status) => (status.used / status.limit > closest.used / closest.limit ? status : closest));
}

// How many weighted tokens the user can still spend before any of their limits; null when no
// limit applies.
export async function getUserUsageHeadroom(userId: string): Promise<number | null> {
  const usageLimits = await loadUserUsageLimits(userId);
  if (usageLimits.length === 0) {
    return null;
  }
  const rollingUsed = await loadRollingUsage(userId, usageLimits, new Date());
  return Math.min(...usageLimits.map((usageLimit, index) => usageLimit.weightedTokens - rollingUsed[index]));
}

export async function recordPlatformTokenUsageEvent(
  billing: PlatformUsageBilling,
  counts: ModelUsageCounts,
  cost: PlatformUsageCost
): Promise<void> {
  await platformUsageRecorder.recordEvent(billing, counts, cost);
}
