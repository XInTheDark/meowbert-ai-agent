import { describe, expect, it } from "vitest";
import type { AdminAntigravityCredential, AntigravityRotationStrategy } from "@meowbert/shared";
import { accountFamilyStatuses, previewRotation } from "./antigravityRotationPreview";

const NOW = Date.UTC(2026, 11, 3, 12);
const inHours = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();

function credential(id: string, weeklyRemaining: number, currentSince: string | null = null): AdminAntigravityCredential {
  return {
    id, label: id, email: null, tierName: null, tierId: null, selected: false, lastError: null, lastUsedAt: null,
    createdAt: inHours(-100), rotationIncluded: true, lastPickedAt: null, rotationCurrentSince: currentSince,
    quota: {
      groups: [{ name: "Gemini Models", remainingPercent: null, resetTime: null, models: [], raw: {},
        buckets: [{ id: "w", label: "Weekly", window: "weekly", remainingPercent: weeklyRemaining, resetTime: inHours(24) }] }],
      checkedAt: inHours(-0.05), error: null, cooldowns: {}
    }
  };
}

function nextUp(strategy: AntigravityRotationStrategy, credentials: AdminAntigravityCredential[]) {
  const rankings = previewRotation(
    credentials,
    { enabled: true, strategy, reservePercent: 5, maxConcurrentAccounts: strategy === "smart" ? 1 : null },
    NOW
  );
  return credentials.filter((entry) => accountFamilyStatuses(rankings, entry.id).some((status) => status.isNext)).map((entry) => entry.id);
}

describe("rotation preview", () => {
  it("shows smart rotation staying on its current account until the dwell passes", () => {
    const credentials = [credential("current", 40, inHours(-0.5)), credential("fuller", 95)];
    expect(nextUp("smart", credentials)).toEqual(["current"]);
    expect(nextUp("balanced", credentials)).toEqual(["fuller"]);
  });

  it("shows smart rotation moving on once the current account is out of quota", () => {
    expect(nextUp("smart", [credential("current", 0, inHours(-0.5)), credential("fuller", 95)])).toEqual(["fuller"]);
  });
});
