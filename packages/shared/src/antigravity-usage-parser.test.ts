import { describe, expect, it } from "vitest";
import { parseAntigravityUsageOutput } from "./antigravity-usage-parser.js";

describe("parseAntigravityUsageOutput", () => {
  it("parses agy usage --json command.data.groups buckets with snake_case fields", () => {
    const stdout = JSON.stringify({
      command: {
        data: {
          credits_remaining: 420,
          groups: [
            {
              name: "Gemini Models",
              buckets: [
                { id: "gemini-5h", window: "5h", remaining_fraction: 0.824, reset_time: "2026-12-03T16:00:00Z" },
                { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.3868888, reset_time: "2026-12-10T00:00:00Z" }
              ]
            },
            {
              name: "Claude and GPT models",
              buckets: [
                { id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "2026-12-10T00:00:00Z" }
              ]
            }
          ]
        }
      }
    });

    const parsed = parseAntigravityUsageOutput(stdout);
    expect(parsed.creditsRemaining).toBe(420);
    expect(parsed.groups).toHaveLength(2);
    expect(parsed.groups[0]).toMatchObject({
      name: "Gemini Models",
      buckets: [
        { id: "gemini-5h", label: "5-hour", window: "5h", remainingPercent: 82.4, resetTime: "2026-12-03T16:00:00Z" },
        { id: "gemini-weekly", label: "Weekly", window: "weekly", remainingPercent: 38.7, resetTime: "2026-12-10T00:00:00Z" }
      ]
    });
    expect(parsed.groups[1]).toMatchObject({
      name: "Claude and GPT models",
      buckets: [
        { id: "3p-weekly", label: "Weekly", window: "weekly", remainingPercent: 100, resetTime: "2026-12-10T00:00:00Z" }
      ]
    });
  });

  it("parses camelCase response.groups and per-model quotaInfo fallbacks", () => {
    const stdout = [
      "Refreshing quota...",
      JSON.stringify({
        response: {
          groups: [
            {
              displayName: "Gemini Models",
              models: [
                { label: "Gemini 4 Neon", quotaInfo: { remainingFraction: 0.65, resetTime: "2026-12-04T00:00:00Z" } },
                { label: "Gemini 3.8 Flash", quotaInfo: { remainingFraction: 0.9, resetTime: "2026-12-05T00:00:00Z" } }
              ]
            }
          ]
        }
      })
    ].join("\n");

    const parsed = parseAntigravityUsageOutput(stdout);
    expect(parsed.groups).toHaveLength(1);
    expect(parsed.groups[0]).toMatchObject({
      name: "Gemini Models",
      remainingPercent: 65,
      resetTime: "2026-12-04T00:00:00Z",
      models: ["Gemini 4 Neon", "Gemini 3.8 Flash"]
    });
  });
});
