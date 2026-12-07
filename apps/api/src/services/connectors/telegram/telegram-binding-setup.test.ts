import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../../lib/db.js", () => ({ query: vi.fn() }));

import { query } from "../../../lib/db.js";
import {
  activateTelegramIngest,
  saveCustomTelegramBinding,
  verifyTelegramBotToken,
  type TelegramBindingSettings
} from "./telegram-binding-setup.js";

const SETTINGS: TelegramBindingSettings = {
  defaultEnvironmentId: "project-1",
  agentId: null,
  tools: {} as TelegramBindingSettings["tools"],
  prefixEnabled: true,
  keywordEnabled: false,
  llmFallbackEnabled: false
};

const fetchMock = vi.fn();

function telegramReplies(...bodies: unknown[]): void {
  for (const body of bodies) fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => body });
}

/** Answers the binding queries: SELECT returns `existingConfig`, INSERT returns the binding id. */
function fakeDatabase(existingConfig: Record<string, unknown> | null): void {
  vi.mocked(query).mockImplementation((async (sql: string) => {
    if (sql.includes("SELECT config_json")) return { rows: existingConfig ? [{ config_json: existingConfig }] : [] };
    if (sql.includes("INSERT INTO connector_bindings")) return { rows: [{ id: "binding-1" }] };
    return { rows: [] };
  }) as never);
}

function savedConfig(): Record<string, unknown> {
  const insert = vi.mocked(query).mock.calls.find(([sql]) => String(sql).includes("INSERT INTO connector_bindings"));
  return JSON.parse(String((insert?.[1] as unknown[])[1]));
}

function statusUpdates(): string[] {
  return vi.mocked(query).mock.calls
    .filter(([sql]) => String(sql).includes("UPDATE connector_bindings"))
    .map(([, params]) => String((params as unknown[])[1]));
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("verifyTelegramBotToken", () => {
  it("reports a rejected token as a bad request with Telegram's reason", async () => {
    telegramReplies({ ok: false, description: "Unauthorized" });
    await expect(verifyTelegramBotToken("bad-token")).resolves.toEqual({ ok: false, statusCode: 400, error: "Unauthorized" });
  });

  it("reports an unreachable Telegram API as a gateway error", async () => {
    fetchMock.mockRejectedValueOnce(new Error("connect ETIMEDOUT"));
    await expect(verifyTelegramBotToken("token")).resolves.toEqual({
      ok: false, statusCode: 502, error: "Telegram bot validation failed: connect ETIMEDOUT"
    });
  });
});

describe("saveCustomTelegramBinding", () => {
  it("keeps the webhook secret and polling offset when the bot token is unchanged", async () => {
    fakeDatabase({ botToken: "token-a", webhookSecret: "kept-secret", lastUpdateId: 900 });
    const saved = await saveCustomTelegramBinding({ workspaceId: "ws-1", botToken: "token-a", mode: "polling", settings: SETTINGS });

    expect(saved).toEqual({ bindingId: "binding-1", webhookSecret: "kept-secret" });
    expect(savedConfig()).toMatchObject({ connectionMode: "custom", botToken: "token-a", webhookSecret: "kept-secret", lastUpdateId: 900 });
  });

  it("starts polling from scratch for a new bot token but keeps the webhook secret", async () => {
    fakeDatabase({ botToken: "token-a", webhookSecret: "kept-secret", lastUpdateId: 900 });
    await saveCustomTelegramBinding({ workspaceId: "ws-1", botToken: "token-b", mode: "polling", settings: SETTINGS });

    expect(savedConfig()).toMatchObject({ botToken: "token-b", webhookSecret: "kept-secret" });
    expect(savedConfig()).not.toHaveProperty("lastUpdateId");
  });

  it("creates a webhook secret for a first binding", async () => {
    fakeDatabase(null);
    const saved = await saveCustomTelegramBinding({ workspaceId: "ws-1", botToken: "token-a", mode: "webhook", settings: SETTINGS });
    expect(saved.webhookSecret).toMatch(/^[0-9a-f]{48}$/);
  });
});

describe("activateTelegramIngest", () => {
  const base = { bindingId: "binding-1", botToken: "token-a", webhookUrl: "https://meowbert.test/hook", webhookSecret: "secret" };

  it("registers the webhook with its secret, then marks the binding active", async () => {
    fakeDatabase(null);
    telegramReplies({ ok: true, result: true });

    await expect(activateTelegramIngest({ ...base, mode: "webhook" })).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/setWebhook$/);
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ url: base.webhookUrl, secret_token: "secret" });
    expect(statusUpdates()).toEqual(["active"]);
  });

  it("clears the webhook for polling, and marks the binding errored when Telegram refuses", async () => {
    fakeDatabase(null);
    telegramReplies({ ok: false, description: "Too Many Requests" });

    await expect(activateTelegramIngest({ ...base, mode: "polling" })).resolves.toEqual({
      ok: false, error: "Telegram polling setup failed: Too Many Requests"
    });
    expect(String(fetchMock.mock.calls[0][0])).toMatch(/\/deleteWebhook$/);
    expect(statusUpdates()).toEqual(["error"]);
  });
});
