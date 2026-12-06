import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));
vi.mock("../../lib/redis.js", () => ({ redis: { publish: vi.fn() } }));

import { query } from "../../lib/db.js";
import { redis } from "../../lib/redis.js";
import { emitTaskEvent } from "./events.js";

describe("emitTaskEvent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it("publishes the stored row's timestamp, not this process's clock", async () => {
    // The worker's clock runs a minute ahead of the database. A client resuming from a live event
    // must not skip events the database stamps within that minute.
    vi.useFakeTimers({ now: new Date("2026-01-01T00:01:00.000Z") });
    vi.mocked(query).mockResolvedValue({
      rows: [{ id: "event-1", created_at: new Date("2026-01-01T00:00:00.250Z") }]
    } as never);

    await emitTaskEvent("task-1", "log", { message: "hello" });

    const [channel, message] = vi.mocked(redis.publish).mock.calls[0] as [string, string];
    expect(channel).toBe("task-events:task-1");
    expect(JSON.parse(message)).toMatchObject({ id: "event-1", createdAt: "2026-01-01T00:00:00.250Z" });
  });
});
