import { z } from "zod";
import type { AntigravityUsageBucket, AntigravityUsageGroup } from "./antigravity.js";

export const ANTIGRAVITY_ROTATION_STRATEGIES = ["smart", "balanced", "soonest_reset", "fixed_order"] as const;
export type AntigravityRotationStrategy = typeof ANTIGRAVITY_ROTATION_STRATEGIES[number];

export const antigravityRotationSettingsSchema = z.object({
  enabled: z.boolean(),
  strategy: z.enum(ANTIGRAVITY_ROTATION_STRATEGIES),
  reservePercent: z.number().int().min(0).max(50)
}).strict();
export type AntigravityRotationSettings = z.infer<typeof antigravityRotationSettingsSchema>;

/** The whole rotation state as the admin panel saves it. Accounts are listed in fixed order. */
export const antigravityRotationInputSchema = antigravityRotationSettingsSchema.extend({
  accounts: z.array(z.object({ id: z.string().uuid(), included: z.boolean() }).strict()).max(200)
    .refine((accounts) => new Set(accounts.map((account) => account.id)).size === accounts.length, "List each account once.")
});
export type AntigravityRotationInput = z.infer<typeof antigravityRotationInputSchema>;

export const DEFAULT_ANTIGRAVITY_ROTATION_SETTINGS: AntigravityRotationSettings = {
  enabled: false,
  strategy: "smart",
  reservePercent: 5
};

export function normalizeAntigravityRotationSettings(value: unknown): AntigravityRotationSettings {
  const parsed = antigravityRotationSettingsSchema.safeParse({
    ...DEFAULT_ANTIGRAVITY_ROTATION_SETTINGS,
    ...(typeof value === "object" && value !== null && !Array.isArray(value) ? value : {})
  });
  return parsed.success ? parsed.data : { ...DEFAULT_ANTIGRAVITY_ROTATION_SETTINGS };
}

/** Google meters each model family separately: models in a family share its 5-hour and weekly limits. */
export type AntigravityQuotaFamily = "gemini" | "third_party" | "other";

export function antigravityQuotaFamily(modelOrGroupName: string | null | undefined): AntigravityQuotaFamily {
  const name = modelOrGroupName?.toLowerCase() ?? "";
  if (name.includes("gemini")) return "gemini";
  if (/claude|gpt|3p|third.?party/.test(name)) return "third_party";
  return "other";
}

export interface AntigravityRotationAccount {
  id: string;
  included: boolean;
  /** Position in the admin's list; lower goes first. */
  position: number;
  groups: AntigravityUsageGroup[] | null;
  checkedAt: string | null;
  /** Quota family to the time until which a run's quota error keeps the account out. */
  cooldowns: Partial<Record<AntigravityQuotaFamily, string>>;
  lastPickedAt: string | null;
}

export type AntigravityAccountAvailability = "ready" | "unknown" | "low" | "blocked";

export interface RankedAntigravityAccount {
  id: string;
  availability: AntigravityAccountAvailability;
  /** When a blocked account is expected back; null when no reset time is known. */
  availableAt: string | null;
  /** True when the account's primary quota window has not started ticking yet. */
  needsKickstart?: boolean;
  /** How urgently the smart strategy wants this account's quota spent; higher goes first. Absent with no readings. */
  smartScore?: number;
}

interface WindowState {
  hours: number;
  remaining: number;
  resetMs: number | null;
  started: boolean;
}

const HOUR_MS = 3_600_000;
const DEFAULT_WINDOW_HOURS = 24;
const FULL_WINDOW_TOLERANCE_MS = 5 * 60_000;
const BLOCKED_WITHOUT_RESET_TTL_MS = HOUR_MS;
const SHORT_WINDOW_WEIGHT = 0.5;
const MIN_PACE = 0.02;
const MAX_PACE = 50;

export function knownAntigravityWindowHours(
  bucket: Pick<AntigravityUsageBucket, "id" | "label" | "window">
): number | null {
  const text = `${bucket.window ?? ""} ${bucket.label} ${bucket.id}`.toLowerCase();
  if (/5[\s_-]*h|five[\s_-]*hour/.test(text)) return 5;
  if (/week|7d|1w/.test(text)) return 168;
  if (/month|30d/.test(text)) return 720;
  if (/daily|24h|1d|day/.test(text)) return 24;
  return null;
}

/**
 * Antigravity does not start a quota window until a model in that family is used.
 * Before first use (or after a window resets), `agy usage` may omit `resetTime`,
 * report an already-elapsed/epoch timestamp, or report a placeholder `now + window`.
 */
export function isUnstartedAntigravityWindow(input: {
  remainingPercent: number | null;
  resetTime: string | null;
  windowHours: number | null;
  now: number;
  checkedAtMs?: number | null;
}): boolean {
  const { remainingPercent, resetTime, windowHours, now, checkedAtMs = null } = input;
  if (remainingPercent === null) return false;
  const parsed = resetTime ? Date.parse(resetTime) : NaN;
  if (Number.isFinite(parsed) && parsed <= now) return true;
  if (remainingPercent < 100) return false;
  if (!Number.isFinite(parsed)) return true;
  if (windowHours !== null) {
    const referenceMs = checkedAtMs !== null && Number.isFinite(checkedAtMs) ? checkedAtMs : now;
    if (parsed - referenceMs >= windowHours * HOUR_MS - FULL_WINDOW_TOLERANCE_MS) {
      return true;
    }
  }
  return false;
}

/** A window whose reset time has passed or has not been kickstarted yet is full and unticking. */
function windowState(bucket: AntigravityUsageBucket, now: number, checkedAtMs: number | null): WindowState | null {
  if (bucket.remainingPercent === null) return null;
  const knownHours = knownAntigravityWindowHours(bucket);
  const hours = knownHours ?? DEFAULT_WINDOW_HOURS;
  if (isUnstartedAntigravityWindow({
    remainingPercent: bucket.remainingPercent,
    resetTime: bucket.resetTime,
    windowHours: knownHours,
    now,
    checkedAtMs
  })) {
    return { hours, remaining: 100, resetMs: null, started: false };
  }
  const parsed = bucket.resetTime ? Date.parse(bucket.resetTime) : NaN;
  if (!Number.isFinite(parsed)) return { hours, remaining: bucket.remainingPercent, resetMs: null, started: true };
  return { hours, remaining: bucket.remainingPercent, resetMs: parsed, started: true };
}

function groupWindows(group: AntigravityUsageGroup, now: number, checkedAtMs: number | null): WindowState[] {
  const buckets = group.buckets.length > 0
    ? group.buckets
    : [{ id: group.name, label: group.name, window: null, remainingPercent: group.remainingPercent, resetTime: group.resetTime }];
  return buckets.map((bucket) => windowState(bucket, now, checkedAtMs)).filter((state): state is WindowState => state !== null);
}

function familyWindows(account: AntigravityRotationAccount, family: AntigravityQuotaFamily, now: number): WindowState[] {
  const groups = account.groups ?? [];
  const matching = groups.filter((group) => antigravityQuotaFamily(group.name) === family);
  const checkedAtMs = account.checkedAt ? Date.parse(account.checkedAt) : null;
  return (matching.length > 0 || groups.length !== 1 ? matching : groups).flatMap((group) => groupWindows(group, now, checkedAtMs));
}

interface Assessment extends RankedAntigravityAccount {
  account: AntigravityRotationAccount;
  windows: WindowState[];
  score: number;
}

function assess(
  account: AntigravityRotationAccount,
  family: AntigravityQuotaFamily,
  reservePercent: number,
  now: number
): Assessment {
  const windows = familyWindows(account, family, now);
  const score = smartScore(windows, now);
  const result = (availability: AntigravityAccountAvailability, availableAtMs: number | null = null): Assessment => ({
    id: account.id, availability, account, windows, score,
    availableAt: availableAtMs === null ? null : new Date(availableAtMs).toISOString()
  });

  const cooldownMs = Date.parse(account.cooldowns[family] ?? "");
  const empty = windows.filter((window) => window.remaining <= 0);
  const blockers = empty.map((window) => window.resetMs);
  if (cooldownMs > now) blockers.push(cooldownMs);
  if (blockers.length > 0) {
    const known = blockers.filter((value): value is number => value !== null);
    if (known.length === blockers.length) return result("blocked", Math.max(...known));
    // Without a reset time only a recent check proves the account is still empty.
    const checkedMs = Date.parse(account.checkedAt ?? "");
    return result(now - checkedMs < BLOCKED_WITHOUT_RESET_TTL_MS ? "blocked" : "unknown");
  }
  if (windows.length === 0) return result("unknown");
  return result(windows.some((window) => window.remaining <= reservePercent) ? "low" : "ready");
}

function longestWindow(windows: WindowState[]): WindowState | null {
  return windows.reduce<WindowState | null>((best, window) => !best || window.hours > best.hours ? window : best, null);
}

/**
 * How far quota left is ahead of time left in a window. 1 is on pace to use it exactly; above 1 some
 * will expire unused, so it should be spent first; below 1 it is running out early and should be saved.
 */
function pace(window: WindowState, now: number): number {
  const timeLeft = window.resetMs === null ? 1 : Math.min(1, (window.resetMs - now) / HOUR_MS / window.hours);
  return Math.min(MAX_PACE, Math.max(MIN_PACE, window.remaining / 100 / Math.max(timeLeft, 0.01)));
}

/**
 * The longest window decides what is worth spending, because its leftovers are lost for days. Shorter
 * windows weigh less: they favor accounts about to refill and hold fresh ones back as spare capacity.
 */
function smartScore(windows: WindowState[], now: number): number {
  const longest = longestWindow(windows);
  return windows.reduce((score, window) =>
    score + Math.log(pace(window, now)) * (window === longest ? 1 : SHORT_WINDOW_WEIGHT), 0);
}

function leastRemaining(windows: WindowState[]): number {
  return Math.min(100, ...windows.map((window) => window.remaining));
}

function needsKickstart(windows: WindowState[]): boolean {
  const longest = longestWindow(windows);
  return longest !== null && !longest.started;
}

function kickstartOrder(a: Assessment, b: Assessment): number {
  return Number(needsKickstart(b.windows)) - Number(needsKickstart(a.windows));
}

function strategyOrder(strategy: AntigravityRotationStrategy, a: Assessment, b: Assessment): number {
  if (strategy === "fixed_order") return 0;
  if (strategy === "balanced") {
    return leastRemaining(b.windows) - leastRemaining(a.windows) || kickstartOrder(a, b);
  }
  if (strategy === "soonest_reset") {
    const kickstart = kickstartOrder(a, b);
    if (kickstart !== 0) return kickstart;
    const resetA = longestWindow(a.windows)?.resetMs ?? Number.MAX_SAFE_INTEGER;
    const resetB = longestWindow(b.windows)?.resetMs ?? Number.MAX_SAFE_INTEGER;
    return resetA - resetB;
  }
  const kickstart = kickstartOrder(a, b);
  if (kickstart !== 0) return kickstart;
  return b.score - a.score;
}

function lastPickedMs(account: AntigravityRotationAccount): number {
  return account.lastPickedAt ? Date.parse(account.lastPickedAt) : 0;
}

const AVAILABILITY_ORDER: Record<AntigravityAccountAvailability, number> = { ready: 0, unknown: 1, low: 2, blocked: 3 };

/** Included accounts for a model family, best first. Blocked accounts come last and must not be used. */
export function rankAntigravityAccounts(input: {
  accounts: readonly AntigravityRotationAccount[];
  settings: Pick<AntigravityRotationSettings, "strategy" | "reservePercent">;
  family: AntigravityQuotaFamily;
  now: number;
}): RankedAntigravityAccount[] {
  const { settings, family, now } = input;
  return input.accounts
    .filter((account) => account.included)
    .map((account) => assess(account, family, settings.reservePercent, now))
    .sort((a, b) => AVAILABILITY_ORDER[a.availability] - AVAILABILITY_ORDER[b.availability]
      || strategyOrder(settings.strategy, a, b)
      || (settings.strategy === "fixed_order" ? 0 : lastPickedMs(a.account) - lastPickedMs(b.account))
      || a.account.position - b.account.position)
    .map(({ id, availability, availableAt, windows, score }) => ({
      id,
      availability,
      availableAt,
      ...(availability !== "blocked" && needsKickstart(windows) ? { needsKickstart: true } : {}),
      ...(windows.length > 0 ? { smartScore: score } : {})
    }));
}
