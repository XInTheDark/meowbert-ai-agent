import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../connector-pairing.js", () => ({
  consumeConnectorPairCodeForConnectorIfPresent: vi.fn()
}));

vi.mock("../shared-connector-chat.js", () => ({
  findSharedWorkspaceBindingBySlug: vi.fn(),
  getConnectorChatContext: vi.fn(),
  listSharedWorkspaceCandidates: vi.fn(),
  upsertConnectorChatContext: vi.fn()
}));

vi.mock("./index.js", () => ({
  getTelegramBindingById: vi.fn(),
  processAuthorizedTelegramMessageForBinding: vi.fn()
}));

import { consumeConnectorPairCodeForConnectorIfPresent } from "../connector-pairing.js";
import {
  findSharedWorkspaceBindingBySlug,
  getConnectorChatContext,
  listSharedWorkspaceCandidates,
  upsertConnectorChatContext,
  type SharedWorkspaceCandidate
} from "../shared-connector-chat.js";
import { getTelegramBindingById, processAuthorizedTelegramMessageForBinding, type TelegramUpdate } from "./index.js";
import { processSharedTelegramUpdate } from "./telegram-shared.js";

const SHARED_TOKEN = "shared-bot-token";

function candidate(slug: string): SharedWorkspaceCandidate {
  return { bindingId: `binding-${slug}`, workspaceId: `workspace-${slug}`, workspaceSlug: slug, workspaceName: slug, hasPairing: true, hasGrant: false };
}

function directMessage(text: string, overrides: { chatId?: number; isBot?: boolean } = {}): TelegramUpdate {
  return {
    update_id: 1,
    message: {
      message_id: 42,
      text,
      chat: { id: overrides.chatId ?? 555, type: "private" },
      from: { id: 777, is_bot: overrides.isBot ?? false }
    }
  } as TelegramUpdate;
}

function sentReplies(fetchMock: ReturnType<typeof vi.fn>): string[] {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).endsWith("/sendMessage"))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)).text as string);
}

describe("processSharedTelegramUpdate", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(consumeConnectorPairCodeForConnectorIfPresent).mockResolvedValue({ handled: false, outcome: "invalid" });
    vi.mocked(getConnectorChatContext).mockResolvedValue(null);
    vi.mocked(getTelegramBindingById).mockResolvedValue({ id: "binding-docs", status: "active" } as never);
    vi.mocked(processAuthorizedTelegramMessageForBinding).mockResolvedValue({ processed: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("ignores group chats and other bots without looking anything up", async () => {
    for (const update of [directMessage("hello", { chatId: -100 }), directMessage("hello", { isBot: true })]) {
      await expect(processSharedTelegramUpdate({ update, sharedBotToken: SHARED_TOKEN })).resolves.toEqual({ processed: false });
    }
    expect(listSharedWorkspaceCandidates).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers a pairing code with its outcome instead of running a task", async () => {
    vi.mocked(consumeConnectorPairCodeForConnectorIfPresent).mockResolvedValue({ handled: true, outcome: "expired" });

    const result = await processSharedTelegramUpdate({ update: directMessage("PAIR-1234"), sharedBotToken: SHARED_TOKEN });

    expect(result).toEqual({ processed: false });
    expect(sentReplies(fetchMock)).toEqual(["That pairing code expired. Generate a new one from the Connectors page."]);
    expect(processAuthorizedTelegramMessageForBinding).not.toHaveBeenCalled();
  });

  it("refuses /workspace use for a workspace the sender cannot use", async () => {
    vi.mocked(listSharedWorkspaceCandidates).mockResolvedValue({ identity: { userId: "user-1", isSuperAdmin: false }, candidates: [candidate("docs")] });
    vi.mocked(findSharedWorkspaceBindingBySlug).mockResolvedValue({ bindingId: "binding-secret", workspaceId: "workspace-secret", workspaceSlug: "secret" } as never);

    await processSharedTelegramUpdate({ update: directMessage("/workspace use secret"), sharedBotToken: SHARED_TOKEN });

    expect(upsertConnectorChatContext).not.toHaveBeenCalled();
    expect(sentReplies(fetchMock)).toEqual(["This Telegram account is not authorized for that workspace."]);
  });

  it("points the chat at a workspace the sender picks with /workspace use", async () => {
    vi.mocked(listSharedWorkspaceCandidates).mockResolvedValue({
      identity: { userId: "user-1", isSuperAdmin: false },
      candidates: [candidate("docs"), candidate("ops")]
    });
    vi.mocked(findSharedWorkspaceBindingBySlug).mockResolvedValue({ bindingId: "binding-ops", workspaceId: "workspace-ops", workspaceSlug: "ops" } as never);

    await processSharedTelegramUpdate({ update: directMessage("/workspace use ops"), sharedBotToken: SHARED_TOKEN });

    expect(upsertConnectorChatContext).toHaveBeenCalledWith(expect.objectContaining({
      externalChatId: "555", bindingId: "binding-ops", workspaceId: "workspace-ops", updatedByUserId: "user-1"
    }));
    expect(sentReplies(fetchMock)).toEqual(["Workspace set to ops."]);
  });

  it("asks the sender to pick when several workspaces fit and none is chosen", async () => {
    vi.mocked(listSharedWorkspaceCandidates).mockResolvedValue({
      identity: { userId: "user-1", isSuperAdmin: false },
      candidates: [candidate("docs"), candidate("ops")]
    });

    const result = await processSharedTelegramUpdate({ update: directMessage("summarize today's tickets"), sharedBotToken: SHARED_TOKEN });

    expect(result).toEqual({ processed: false });
    expect(sentReplies(fetchMock)).toEqual(["Multiple workspaces are available. Use /workspace list then /workspace use <slug>."]);
    expect(processAuthorizedTelegramMessageForBinding).not.toHaveBeenCalled();
  });

  it("uses the sender's only workspace and hands the message to it with the shared bot", async () => {
    vi.mocked(listSharedWorkspaceCandidates).mockResolvedValue({ identity: { userId: "user-1", isSuperAdmin: false }, candidates: [candidate("docs")] });

    const result = await processSharedTelegramUpdate({ update: directMessage("summarize today's tickets"), sharedBotToken: SHARED_TOKEN });

    expect(result).toEqual({ processed: true });
    expect(upsertConnectorChatContext).toHaveBeenCalledWith(expect.objectContaining({ bindingId: "binding-docs", externalChatId: "555" }));
    expect(processAuthorizedTelegramMessageForBinding).toHaveBeenCalledWith(expect.objectContaining({
      rawText: "summarize today's tickets",
      chatId: "555",
      inboundMessageId: "42",
      actorUserId: "user-1",
      botTokenOverride: SHARED_TOKEN
    }));
  });

  it("asks an unpaired sender to pair before running tasks", async () => {
    vi.mocked(listSharedWorkspaceCandidates).mockResolvedValue({ identity: null, candidates: [candidate("docs")] });

    const result = await processSharedTelegramUpdate({ update: directMessage("summarize today's tickets"), sharedBotToken: SHARED_TOKEN });

    expect(result).toEqual({ processed: false });
    expect(sentReplies(fetchMock)).toEqual(["Pair your Telegram account before sending shared-workspace task requests."]);
    expect(processAuthorizedTelegramMessageForBinding).not.toHaveBeenCalled();
  });
});
