import { describe, expect, it } from "vitest";
import { taskHistorySegmentCutoffIso } from "./task-history-segment-store.js";

const DAY_MS = 24 * 60 * 60 * 1000;

describe("taskHistorySegmentCutoffIso", () => {
  it("keeps one cutoff for a whole day, so passes minutes apart cool the same segments", () => {
    const morning = Date.parse("2026-12-19T08:57:00Z");
    const evening = Date.parse("2026-12-19T23:59:59Z");

    expect(taskHistorySegmentCutoffIso(21, morning)).toBe("2026-11-28T00:00:00.000Z");
    expect(taskHistorySegmentCutoffIso(21, evening)).toBe("2026-11-28T00:00:00.000Z");
    expect(taskHistorySegmentCutoffIso(21, evening + 1000)).toBe("2026-11-29T00:00:00.000Z");
  });

  it("never cools history younger than the retention period", () => {
    const now = Date.parse("2026-12-19T10:54:16Z");
    expect(Date.parse(taskHistorySegmentCutoffIso(21, now))).toBeLessThanOrEqual(now - 21 * DAY_MS);
  });
});
