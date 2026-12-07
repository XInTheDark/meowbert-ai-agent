import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/db.js", () => ({
  query: vi.fn()
}));

import { query } from "../../lib/db.js";
import { sendDiscordResultIfNeeded } from "./discord.js";
import { sendTelegramResultIfNeeded } from "./telegram.js";

type QueryResult = { rowCount: number; rows: unknown[] };

// Answers each SQL statement by the table it reads or writes, and records every call.
function mockDatabase(input: { bindingConfig: Record<string, unknown>; sharedBot?: { bot_token: string | null; enabled: boolean } }) {
  vi.mocked(query).mockImplementation((async (sql: string): Promise<QueryResult> => {
    if (sql.includes("FROM connector_threads")) {
      return { rowCount: 1, rows: [{ external_chat_id: "123", external_thread_id: null, binding_id: "binding-1" }] };
    }
    if (sql.includes("FROM connector_bindings")) {
      return { rowCount: 1, rows: [{ config_json: input.bindingConfig }] };
    }
    if (sql.includes("FROM shared_connector_settings")) {
      return input.sharedBot ? { rowCount: 1, rows: [input.sharedBot] } : { rowCount: 0, rows: [] };
    }
    return { rowCount: 1, rows: [] };
  }) as never);
}

function insertedRows(table: string): unknown[][] {
  return vi.mocked(query).mock.calls
    .filter(([sql]) => String(sql).includes(`INSERT INTO ${table}`))
    .map(([, params]) => params as unknown[]);
}

describe("bot connector result delivery", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fails without sending when a shared binding's platform bot is disabled", async () => {
    mockDatabase({ bindingConfig: { connectionMode: "shared", botToken: "own-token" }, sharedBot: { bot_token: "shared", enabled: false } });

    const result = await sendDiscordResultIfNeeded("task-1", "thread-1", "Done");

    expect(result).toEqual({ status: "failed", channel: "discord", detail: "Shared Discord bot token is missing." });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends long results in chunks and links the last message to the task", async () => {
    mockDatabase({ bindingConfig: { connectionMode: "custom", botToken: "bot-token" } });
    fetchMock
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 11 } }) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 12 } }) });

    const result = await sendTelegramResultIfNeeded("task-1", "thread-1", `${"a".repeat(3000)}\n${"b".repeat(3000)}`);

    expect(result).toEqual({ status: "sent", channel: "telegram", externalMessageId: "12" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.telegram.org/botbot-token/sendMessage");
    expect(insertedRows("connector_message_links")).toEqual([["thread-1", "12", "task-1"]]);
  });

  it("records a failed send as a task error event", async () => {
    mockDatabase({ bindingConfig: { connectionMode: "custom", botToken: "bot-token" } });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403, json: async () => ({ message: "Missing Access" }) });

    const result = await sendDiscordResultIfNeeded("task-1", "thread-1", "Done");

    expect(result).toEqual({ status: "failed", channel: "discord", detail: "Missing Access" });
    expect(insertedRows("task_events")).toEqual([["task-1", JSON.stringify({ discordError: "Missing Access" })]]);
    expect(insertedRows("connector_message_links")).toEqual([]);
  });
});
