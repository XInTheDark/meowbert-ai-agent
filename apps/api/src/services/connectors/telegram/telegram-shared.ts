import {
  consumeConnectorPairCodeForConnectorIfPresent,
  type ConsumeConnectorPairCodeResult
} from "../connector-pairing.js";
import {
  findSharedWorkspaceBindingBySlug,
  getConnectorChatContext,
  listSharedWorkspaceCandidates,
  upsertConnectorChatContext,
  type ExternalConnectorIdentity,
  type SharedWorkspaceCandidate
} from "../shared-connector-chat.js";
import {
  getTelegramBindingById,
  processAuthorizedTelegramMessageForBinding,
  type TelegramUpdate,
  type TelegramUpdateProcessResult
} from "./index.js";

interface TelegramWorkspaceCommand {
  command: "workspace_list" | "workspace_use";
  slug?: string;
}

function parseWorkspaceCommand(text: string): TelegramWorkspaceCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return null;
  }

  const parts = trimmed.split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }

  const head = parts[0].toLowerCase();
  if (head !== "/workspace") {
    return null;
  }

  const action = (parts[1] ?? "").toLowerCase();
  if (action === "list") {
    return { command: "workspace_list" };
  }

  if (action === "use") {
    const slug = parts[2]?.trim();
    if (!slug) {
      return null;
    }
    return { command: "workspace_use", slug };
  }

  return null;
}

async function sendTelegramTextMessage(input: {
  botToken: string | null;
  chatId: string;
  threadId: string;
  text: string;
}): Promise<void> {
  if (!input.botToken || !input.text.trim()) {
    return;
  }

  const payload: Record<string, unknown> = {
    chat_id: input.chatId,
    text: input.text
  };

  if (input.threadId) {
    payload.message_thread_id = Number(input.threadId);
  }

  await fetch(`https://api.telegram.org/bot${input.botToken}/sendMessage`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  }).catch(() => {
    // Best-effort status messaging only.
  });
}

function formatWorkspaceListMessage(workspaces: Array<{ workspaceSlug: string; workspaceName: string }>): string {
  if (workspaces.length === 0) {
    return "No shared Telegram workspaces are available for this account yet.";
  }

  const list = workspaces
    .map((workspace) => `- ${workspace.workspaceSlug} (${workspace.workspaceName})`)
    .join("\n");
  return `Accessible workspaces:\n${list}`;
}

function buildPairingAttemptResponse(outcome: ConsumeConnectorPairCodeResult["outcome"]): string {
  if (outcome === "paired") {
    return "Pairing complete. You're now authorized to send tasks from this Telegram account.";
  }
  if (outcome === "expired") {
    return "That pairing code expired. Generate a new one from the Connectors page.";
  }
  if (outcome === "already_used") {
    return "That pairing code was already used. Generate a new one if needed.";
  }
  if (outcome === "already_linked") {
    return "That Telegram account is already paired with another Meowbert user.";
  }
  return "Pairing code not recognized. Generate a fresh code from the Connectors page.";
}

interface InboundSharedTelegramMessage {
  message: NonNullable<TelegramUpdate["message"]>;
  rawText: string;
  chatId: string;
  threadId: string;
  senderUserId: string;
  inboundMessageId: string | null;
}

interface SharedTelegramSender {
  identity: ExternalConnectorIdentity | null;
  candidates: SharedWorkspaceCandidate[];
}

type Reply = (text: string) => Promise<void>;

/** The update's message and ids, or null when the shared bot should ignore it (bots, groups, empty messages). */
function readInboundSharedMessage(update: TelegramUpdate): InboundSharedTelegramMessage | null {
  const message = update.message;
  const rawText = (message?.text ?? message?.caption ?? "").trim();
  const chatIdRaw = message?.chat.id;
  const messageIdRaw = message?.message_id;
  const senderUserIdRaw = message?.from?.id;
  const isSenderBot = message?.from?.is_bot === true;
  const hasAttachments = !!(message?.photo?.length || message?.document);

  if (!message || (!rawText && !hasAttachments) || !chatIdRaw || typeof senderUserIdRaw !== "number" || !Number.isInteger(senderUserIdRaw) || isSenderBot) {
    return null;
  }

  // Shared Telegram v1 is DM-only. Telegram private chat ids are positive integers.
  if (chatIdRaw <= 0) {
    return null;
  }

  return {
    message,
    rawText,
    chatId: String(chatIdRaw),
    threadId: String(message.message_thread_id ?? ""),
    senderUserId: String(senderUserIdRaw),
    inboundMessageId: typeof messageIdRaw === "number" && Number.isInteger(messageIdRaw) ? String(messageIdRaw) : null
  };
}

/** Consumes a pairing code in the message, if any, and tells the sender how it went. */
async function replyToPairingCode(inbound: InboundSharedTelegramMessage, reply: Reply): Promise<boolean> {
  if (!inbound.rawText) {
    return false;
  }

  const pairingAttempt = await consumeConnectorPairCodeForConnectorIfPresent({
    connectorType: "telegram",
    externalUserId: inbound.senderUserId,
    messageText: inbound.rawText
  });
  if (pairingAttempt.handled) {
    await reply(buildPairingAttemptResponse(pairingAttempt.outcome));
  }
  return pairingAttempt.handled;
}

/** `/workspace use <slug>`: points this chat at a shared workspace the sender may use. */
async function useWorkspace(inbound: InboundSharedTelegramMessage, sender: SharedTelegramSender, slug: string, reply: Reply): Promise<void> {
  const targetBinding = await findSharedWorkspaceBindingBySlug({ connectorType: "telegram", workspaceSlug: slug });
  if (!targetBinding) {
    await reply("Workspace not found or Telegram shared connector is not enabled for that workspace.");
    return;
  }

  const isAllowed = sender.identity?.isSuperAdmin === true
    || sender.candidates.some((candidate) => candidate.bindingId === targetBinding.bindingId);
  if (!isAllowed) {
    await reply("This Telegram account is not authorized for that workspace.");
    return;
  }

  await upsertConnectorChatContext({
    connectorType: "telegram",
    externalChatId: inbound.chatId,
    externalThreadId: inbound.threadId,
    bindingId: targetBinding.bindingId,
    workspaceId: targetBinding.workspaceId,
    updatedByUserId: sender.identity?.userId ?? null
  });
  await reply(`Workspace set to ${targetBinding.workspaceSlug}.`);
}

/** The workspace this chat uses: its chosen one, else the sender's only one; asks to pick when there are several. */
async function resolveActiveCandidate(
  inbound: InboundSharedTelegramMessage,
  sender: SharedTelegramSender,
  reply: Reply
): Promise<SharedWorkspaceCandidate | null> {
  const existingContext = await getConnectorChatContext({
    connectorType: "telegram",
    externalChatId: inbound.chatId,
    externalThreadId: inbound.threadId
  });
  const selectedCandidate = existingContext
    ? sender.candidates.find((candidate) => candidate.bindingId === existingContext.bindingId) ?? null
    : null;
  if (selectedCandidate) {
    return selectedCandidate;
  }

  if (sender.candidates.length !== 1) {
    await reply("Multiple workspaces are available. Use /workspace list then /workspace use <slug>.");
    return null;
  }

  const onlyCandidate = sender.candidates[0];
  await upsertConnectorChatContext({
    connectorType: "telegram",
    externalChatId: inbound.chatId,
    externalThreadId: inbound.threadId,
    bindingId: onlyCandidate.bindingId,
    workspaceId: onlyCandidate.workspaceId,
    updatedByUserId: sender.identity?.userId ?? null
  });
  return onlyCandidate;
}

export async function processSharedTelegramUpdate(input: {
  update: TelegramUpdate;
  sharedBotToken: string | null;
}): Promise<TelegramUpdateProcessResult> {
  const inbound = readInboundSharedMessage(input.update);
  if (!inbound) {
    return { processed: false };
  }

  const reply: Reply = (text) => sendTelegramTextMessage({
    botToken: input.sharedBotToken,
    chatId: inbound.chatId,
    threadId: inbound.threadId,
    text
  });
  if (await replyToPairingCode(inbound, reply)) {
    return { processed: false };
  }

  const command = inbound.rawText ? parseWorkspaceCommand(inbound.rawText) : null;
  const sender = await listSharedWorkspaceCandidates({ connectorType: "telegram", externalUserId: inbound.senderUserId });
  if (command?.command === "workspace_list") {
    await reply(formatWorkspaceListMessage(sender.candidates));
    return { processed: false };
  }
  if (command?.command === "workspace_use") {
    await useWorkspace(inbound, sender, command.slug ?? "", reply);
    return { processed: false };
  }
  if (sender.candidates.length === 0) {
    return { processed: false };
  }

  const activeCandidate = await resolveActiveCandidate(inbound, sender, reply);
  if (!activeCandidate) {
    return { processed: false };
  }

  const binding = await getTelegramBindingById(activeCandidate.bindingId);
  if (!binding || binding.status !== "active") {
    return { processed: false };
  }
  const actorUserId = sender.identity?.userId;
  if (!actorUserId) {
    await reply("Pair your Telegram account before sending shared-workspace task requests.");
    return { processed: false };
  }

  return processAuthorizedTelegramMessageForBinding({
    binding,
    message: inbound.message,
    rawText: inbound.rawText,
    chatId: inbound.chatId,
    threadId: inbound.threadId,
    inboundMessageId: inbound.inboundMessageId,
    actorUserId,
    botTokenOverride: input.sharedBotToken
  });
}
