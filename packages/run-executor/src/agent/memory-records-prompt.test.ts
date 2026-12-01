import { describe, expect, it } from "vitest";
import type { MemoryRecord, MemoryRecordType } from "@meowbert/shared";
import { renderPinnedRecords } from "./memory-records-prompt.js";

function record(key: string, type: MemoryRecordType, value = "A point that holds."): MemoryRecord {
  return {
    id: key, key, scope: "project", type, value, pinned: true, source: "user", sourceDetail: null, sourceTaskId: null,
    sourceUserId: null, link: null, status: "active", version: 1, retiredReason: null, projectId: "p", taskId: null,
    createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z"
  };
}

const shownKeys = (lines: string[]) => lines.flatMap((line) => /`project\/([^`]+)`/.exec(line)?.[1] ?? []);

describe("renderPinnedRecords", () => {
  it("shows every record that fits", () => {
    const { lines, omitted } = renderPinnedRecords([record("b", "fact"), record("a", "instruction")]);
    expect(omitted).toBe(0);
    expect(shownKeys(lines)).toEqual(["a", "b"]);
  });

  it("leaves out the lowest-priority types first when over budget and counts them", () => {
    const long = "x".repeat(300);
    const records = [record("question", "open_question", long), record("rule", "instruction", long), record("limit", "constraint", long)];
    const { lines, omitted } = renderPinnedRecords(records, 750);
    expect(shownKeys(lines)).toEqual(["rule", "limit"]);
    expect(omitted).toBe(1);
  });
});
