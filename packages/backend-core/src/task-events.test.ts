import { describe, expect, it, vi } from "vitest";
import { TASK_EVENT_CHANNEL_PREFIX, WORKSPACE_NOTIFICATION_CHANNEL_PREFIX } from "@meowbert/shared";
import { createTaskEventAppender } from "./task-events.js";

function createDeps(workspaceRows: Array<{ workspace_id: string }> | Error = [{ workspace_id: "ws-1" }]) {
  const query = vi.fn(async (text: string) => {
    if (text.includes("INSERT INTO task_events")) {
      return { rows: [{ id: "event-1", created_at: "2026-01-02T03:04:05.000Z" }] };
    }
    if (workspaceRows instanceof Error) throw workspaceRows;
    return { rows: workspaceRows };
  });
  const publish = vi.fn(async () => 1);
  return { deps: { db: { query: query as never }, publish }, query, publish };
}

describe("createTaskEventAppender", () => {
  it("publishes the stored event with the database timestamp to the task channel", async () => {
    const { deps, publish } = createDeps();
    await createTaskEventAppender(deps)("task-1", "message", { text: "hi" });

    expect(publish).toHaveBeenCalledTimes(1);
    const [channel, message] = publish.mock.calls[0] as unknown as [string, string];
    expect(channel).toBe(`${TASK_EVENT_CHANNEL_PREFIX}task-1`);
    expect(JSON.parse(message)).toEqual({
      id: "event-1",
      taskId: "task-1",
      type: "message",
      payload: { text: "hi" },
      createdAt: "2026-01-02T03:04:05.000Z"
    });
  });

  it("also publishes notifications to the task's workspace channel", async () => {
    const { deps, publish } = createDeps();
    await createTaskEventAppender(deps)("task-1", "notification", {});

    expect(publish.mock.calls.map((call) => (call as unknown as [string])[0])).toEqual([
      `${TASK_EVENT_CHANNEL_PREFIX}task-1`,
      `${WORKSPACE_NOTIFICATION_CHANNEL_PREFIX}ws-1`
    ]);
  });

  it("keeps the event when the workspace lookup fails", async () => {
    const { deps, publish } = createDeps(new Error("db down"));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(createTaskEventAppender(deps)("task-1", "notification", {})).resolves.toBeUndefined();
    expect(publish).toHaveBeenCalledTimes(1);
    consoleError.mockRestore();
  });
});
