import { beforeEach, describe, expect, it, vi } from "vitest";

const history = vi.hoisted(() => ({
  saves: [] as Array<{ source: string; finish: () => void }>,
  workTree: "/workspace/.memory" as string | null
}));

vi.mock("@meowbert/shared/memory-history", () => ({
  MEMORY_HISTORY_EVENT_CHANNEL: "memory-history",
  resolveMemoryHistoryTarget: vi.fn(async () => ({
    target: { workspaceId: "w", repo: { gitDir: "/history/w/repo.git", workTree: history.workTree } },
    unavailable: null
  })),
  // Each save stays open until the test finishes it, like a slow pass over network storage.
  saveMemoryHistory: vi.fn(({ meta }: { meta: { source: string } }) => new Promise((resolve) => {
    history.saves.push({ source: meta.source, finish: () => resolve({ status: "unchanged", oversized: ["big.md"] }) });
  }))
}));
vi.mock("./context.js", () => ({ memoryHistoryContext: () => ({ db: vi.fn() }) }));
vi.mock("./storage-copy.js", () => ({ restoreFromStorage: vi.fn() }));

import { saveWorkspaceMemoryHistoryInBackground } from "./save.js";

const outside = { source: "outside" as const, title: "Changes before a task started" };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  history.saves = [];
  history.workTree = "/workspace/.memory";
});

describe("saving Memory history in the background", () => {
  it("covers runs that start together with one save, and saves again for a later run", async () => {
    const first = saveWorkspaceMemoryHistoryInBackground("w", outside);
    const second = saveWorkspaceMemoryHistoryInBackground("w", outside);
    const other = saveWorkspaceMemoryHistoryInBackground("other", outside);
    expect(second).toBe(first);
    expect(other).not.toBe(first);
    await settle();
    expect(history.saves).toHaveLength(1);

    // The first save is now reading the folder, so an edit made from here on needs its own save.
    const later = saveWorkspaceMemoryHistoryInBackground("w", outside);
    expect(later).not.toBe(first);
    history.saves[0]!.finish();
    await first;
    await settle();
    history.saves[1]!.finish();
    await settle();
    history.saves[2]!.finish();
    await later;
    expect(history.saves).toHaveLength(3);
  });

  it("never merges a run's own save, and hands the index what the save recorded", async () => {
    const task = { source: "task" as const, title: "A task" };
    const first = saveWorkspaceMemoryHistoryInBackground("w", task);
    const second = saveWorkspaceMemoryHistoryInBackground("w", task);
    expect(second).not.toBe(first);
    await settle();
    history.saves[0]!.finish();
    expect(await first).toEqual({ repo: { gitDir: "/history/w/repo.git", workTree: "/workspace/.memory" }, oversized: ["big.md"] });
    await settle();
    history.saves[1]!.finish();
    await second;
  });

  it("gives the index nothing to read when the Memory files are not on this server", async () => {
    history.workTree = null;
    const saved = saveWorkspaceMemoryHistoryInBackground("w", outside);
    await settle();
    history.saves[0]!.finish();
    expect(await saved).toBeNull();
  });
});
