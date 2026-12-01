import { describe, expect, it, vi } from "vitest";
import { retireMemoryRecord, setMemoryRecord, type MemoryRecordTarget, type MemoryRecordWrite } from "./memory-records-store.js";

const target: MemoryRecordTarget = { workspaceId: "w", scope: "project", projectId: "p", taskId: null };

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "r1", key: "release-branch", scope: "project", type: "decision", value: "Release from main.", pinned: true, source: "user",
    source_detail: null, source_task_id: null, source_user_id: null, link: null, status: "active", version: 1, retired_reason: null,
    project_id: "p", task_id: null, created_at: "2026-11-30T00:00:00Z", updated_at: "2026-11-30T00:00:00Z", ...overrides
  };
}

function write(overrides: Partial<MemoryRecordWrite> = {}): MemoryRecordWrite {
  return { key: "release-branch", type: null, value: null, pinned: null, source: "task", sourceDetail: null, sourceTaskId: null, sourceUserId: null, link: null, ...overrides };
}

// Answers each statement by its kind, echoing inserted and updated rows back.
function fakeDb(existing: Record<string, unknown> | null, activeCount = 0, latestVersion = 0) {
  const statements: string[] = [];
  const db = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes("pg_advisory_xact_lock")) return { rows: [] };
    statements.push(sql.trim().split(/\s+/)[0]!);
    if (sql.includes("MAX(version)")) return { rows: [{ version: latestVersion }] };
    if (sql.includes("FOR UPDATE")) return { rows: existing ? [existing] : [] };
    if (sql.includes("COUNT(*)")) return { rows: [{ count: activeCount }] };
    if (sql.startsWith("INSERT")) return { rows: [row({ id: "r2", type: params[5], value: params[6], pinned: params[7], version: params[13] })] };
    if (sql.includes("SET pinned")) return { rows: [row({ ...existing, pinned: params[1], link: params[2] })] };
    if (sql.includes("'retired'")) return { rows: [row({ ...existing, status: "retired", retired_reason: params[1] })] };
    return { rows: [] };
  });
  return { db, statements };
}

describe("setMemoryRecord", () => {
  it("needs a type and a value to create a record, and pins decisions by default", async () => {
    await expect(setMemoryRecord(fakeDb(null).db, target, write({ value: "Release from main." }))).rejects.toThrow(/needs a type and a value/);
    const created = await setMemoryRecord(fakeDb(null).db, target, write({ type: "decision", value: "Release from main." }));
    expect(created).toMatchObject({ change: "created", record: { version: 1, pinned: true } });
  });

  it("continues the version numbers of a key that was retired and set again", async () => {
    const created = await setMemoryRecord(fakeDb(null, 0, 3).db, target, write({ type: "decision", value: "Release from main." }));
    expect(created).toMatchObject({ change: "created", record: { version: 4 } });
  });

  it("refuses a new record when the scope is full", async () => {
    await expect(setMemoryRecord(fakeDb(null, 500).db, target, write({ type: "fact", value: "x" }))).rejects.toThrow(/already has 500/);
  });

  it("keeps the old version when the value changes", async () => {
    const { db, statements } = fakeDb(row());
    const result = await setMemoryRecord(db, target, write({ value: "Release from the release branch." }));
    expect(result).toMatchObject({ change: "updated", record: { version: 2, value: "Release from the release branch." } });
    expect(statements).toEqual(["SELECT", "UPDATE", "INSERT"]);
  });

  it("edits the current version in place when only pinning changes, and does nothing when nothing changes", async () => {
    const pinned = fakeDb(row());
    expect(await setMemoryRecord(pinned.db, target, write({ pinned: false }))).toMatchObject({ change: "updated", record: { version: 1, pinned: false } });
    expect(pinned.statements).toEqual(["SELECT", "UPDATE"]);
    const same = fakeDb(row());
    expect(await setMemoryRecord(same.db, target, write({ value: "Release from main." }))).toMatchObject({ change: "unchanged" });
    expect(same.statements).toEqual(["SELECT"]);
  });

  it("rejects a target whose scope does not match its project and task", async () => {
    await expect(setMemoryRecord(fakeDb(null).db, { ...target, scope: "task" }, write({ type: "fact", value: "x" }))).rejects.toThrow(/needs a project and a task/);
  });
});

describe("retireMemoryRecord", () => {
  it("needs a reason and an active record", async () => {
    await expect(retireMemoryRecord(fakeDb(row()).db, target, "release-branch", "  ")).rejects.toThrow(/Say why/);
    await expect(retireMemoryRecord(fakeDb(null).db, target, "release-branch", "Moved to trunk.")).rejects.toThrow(/no active project record/);
    expect(await retireMemoryRecord(fakeDb(row()).db, target, "release-branch", "Moved to trunk.")).toMatchObject({ status: "retired", retiredReason: "Moved to trunk." });
  });
});
