import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { startTaskSearchSyncLoop } from "./sync.js";

const ensureIndex = vi.hoisted(() => vi.fn());

vi.mock("./client.js", () => ({
  ensureTaskSearchIndex: ensureIndex,
  getTaskSearchSyncBatchSize: () => 10,
  getTaskSearchSyncIntervalMs: () => 1000,
  isTaskSearchEnabled: () => true
}));
vi.mock("./sync-queue.js", () => ({ claimTaskSearchSyncBatch: vi.fn(async () => []) }));
vi.mock("./sync-batch.js", () => ({ syncClaimedTaskSearchItems: vi.fn(async () => null) }));

const logger = { info: vi.fn(), warn: vi.fn() } as never as Parameters<typeof startTaskSearchSyncLoop>[0];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("retries less often during an outage and still recovers within 30 seconds", async () => {
  ensureIndex.mockRejectedValue(new Error("unreachable"));
  const loop = startTaskSearchSyncLoop(logger);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(ensureIndex.mock.calls.length).toBeLessThan(12);

  const attempts = ensureIndex.mock.calls.length;
  ensureIndex.mockResolvedValue(undefined);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(ensureIndex.mock.calls.length).toBe(attempts + 1);
  loop.stop();
});
