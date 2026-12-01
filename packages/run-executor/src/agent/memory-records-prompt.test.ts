import { describe, expect, it } from "vitest";
import type { MemoryRecord, MemoryRecordScope } from "@meowbert/shared";
import { renderPinnedRecords } from "./memory-records-prompt.js";

function record(key: string, scope: MemoryRecordScope, value = "A point that holds."): MemoryRecord {
  return {
    id: key, key, scope, value, pinned: true, source: "user", link: null, ownerTaskId: null, status: "active", version: 1,
    retiredReason: null, projectId: scope === "workspace" ? null : "p", taskId: scope === "task" ? "t" : null,
    createdAt: "2026-11-30T00:00:00.000Z", updatedAt: "2026-11-30T00:00:00.000Z"
  };
}

const shownKeys = (lines: string[]) => lines.flatMap((line) => /`[a-z]+\/([^`]+)`/.exec(line)?.[1] ?? []);

describe("renderPinnedRecords", () => {
  it("shows every record that fits, narrowest scope first", () => {
    const { lines, omitted } = renderPinnedRecords([record("b", "workspace"), record("a", "project"), record("c", "task")]);
    expect(omitted).toBe(0);
    expect(shownKeys(lines)).toEqual(["c", "a", "b"]);
  });

  it("leaves out the broadest scopes first when over budget and counts them", () => {
    const long = "x".repeat(300);
    const records = [record("everywhere", "workspace", long), record("here", "project", long), record("mine", "task", long)];
    const { lines, omitted } = renderPinnedRecords(records, 750);
    expect(shownKeys(lines)).toEqual(["mine", "here"]);
    expect(omitted).toBe(1);
  });
});
