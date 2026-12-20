import { describe, expect, it } from "vitest";
import { antigravityCacheHitRate, antigravityCacheLifetimeQuerySchema } from "./antigravity-cache-lifetime.js";

describe("antigravityCacheLifetimeQuerySchema", () => {
  it("defaults to a week in UTC with no filters", () => {
    expect(antigravityCacheLifetimeQuerySchema.parse({})).toEqual({ days: 7, timeZone: "UTC" });
  });

  it("rejects windows it does not offer, half an hour range, and unknown time zones", () => {
    expect(antigravityCacheLifetimeQuerySchema.safeParse({ days: "90" }).success).toBe(false);
    expect(antigravityCacheLifetimeQuerySchema.safeParse({ hourFrom: "6" }).success).toBe(false);
    expect(antigravityCacheLifetimeQuerySchema.safeParse({ hourFrom: "12", hourTo: "6" }).success).toBe(false);
    expect(antigravityCacheLifetimeQuerySchema.safeParse({ timeZone: "Mars/Olympus" }).success).toBe(false);
    expect(antigravityCacheLifetimeQuerySchema.safeParse({ hourFrom: "18", hourTo: "24", timeZone: "Asia/Singapore" }).success).toBe(true);
  });
});

describe("antigravityCacheHitRate", () => {
  it("is the cached share of prompt tokens, and null without any", () => {
    expect(antigravityCacheHitRate({ inputTokens: 400, cachedInputTokens: 300 })).toBe(0.75);
    expect(antigravityCacheHitRate({ inputTokens: 0, cachedInputTokens: 0 })).toBeNull();
  });
});
