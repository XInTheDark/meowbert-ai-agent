import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./indexer.js", () => ({ syncTaskSearchDocuments: vi.fn() }));
vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));

import { query } from "../../lib/db.js";
import { syncTaskSearchDocuments } from "./indexer.js";
import { syncClaimedTaskSearchItems } from "./sync-batch.js";
import { claimTaskSearchSyncBatch } from "./sync-queue.js";

const LOCKED_AT = "2026-12-03 09:53:23.464713+00";
const item = (taskId: string, attempts = 1) => ({ taskId, attempts, lockedAt: LOCKED_AT });

function settled(verb: "DELETE" | "UPDATE"): string[] {
  return vi.mocked(query).mock.calls
    .filter(([sql]) => sql.trimStart().startsWith(verb))
    .flatMap(([, params]) => params?.[0] as string[]);
}

describe("task search sync batch", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(query).mockResolvedValue({ rows: [] } as never);
  });

  it("completes a claim with the full-precision lock time it was given", async () => {
    vi.mocked(query).mockResolvedValueOnce({ rows: [{ task_id: "a", locked_at: LOCKED_AT, attempts: 1 }] } as never);
    const claimed = await claimTaskSearchSyncBatch(10);
    await syncClaimedTaskSearchItems(claimed);
    expect(vi.mocked(query).mock.calls.at(-1)?.[1]).toEqual([["a"], [LOCKED_AT]]);
  });

  it("retries a rejected task without holding back the others", async () => {
    vi.mocked(syncTaskSearchDocuments).mockImplementation(async (ids) => {
      if (ids.includes("bad")) throw new Error("rejected");
    });
    const error = await syncClaimedTaskSearchItems([item("bad", 2), item("retry", 2), item("new-1"), item("new-2")]);
    expect(error).toBeInstanceOf(Error);
    expect(settled("DELETE").sort()).toEqual(["new-1", "new-2", "retry"]);
    expect(settled("UPDATE")).toEqual(["bad"]);
  });
});
