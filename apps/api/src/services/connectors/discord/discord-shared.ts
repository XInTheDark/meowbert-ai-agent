import {
  consumeConnectorPairCodeForConnectorIfPresent,
  type ConsumeConnectorPairCodeResult
} from "../connector-pairing.js";
import {
  getConnectorChatContext,
  listSharedWorkspaceCandidates,
  type ConnectorChatContext
} from "../shared-connector-chat.js";
import {
  getDiscordBindingById,
  processAuthorizedDiscordMessageForBinding,
  type DiscordMessage,
  type DiscordMessageProcessResult
} from "./index.js";
import { resolveDiscordConnectionMode, syncDiscordBindingBotIdentityIfChanged } from "./discord-binding-state.js";
import {
  normalizeDiscordSnowflake,
  parseSharedCommand,
  resolveChannelContextOrOnlyCandidate,
  runSharedDiscordCommand,
  type SharedDiscordChannelScope
} from "./discord-shared-commands.js";

function normalizeIsoTimestamp(input: unknown): string | null {
  if (typeof input !== "string" || input.trim().length === 0) {
    return null;
  }

  const parsed = new Date(input);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed.toISOString();
}

function messageMentionsBot(message: DiscordMessage, botUserId: string): boolean {
  if (!Array.isArray(message.mentions)) {
    return false;
  }

  return message.mentions.some((mention) => normalizeDiscordSnowflake(mention?.id) === botUserId);
}

function normalizeInboundMessageText(rawText: string, botUserId: string | null): string {
  if (!botUserId) {
    return rawText.trim();
  }

  return rawText
    .replace(new RegExp(`<@!?${botUserId}>`, "g"), "")
    .replace(/\s+/g, " ")
    .trim();
}

function buildPairingAttemptResponse(outcome: ConsumeConnectorPairCodeResult["outcome"]): string {
  if (outcome === "paired") {
    return "Pairing complete. You're now authorized to send tasks from this Discord account.";
  }
  if (outcome === "expired") {
    return "That pairing code expired. Generate a new one from the Connectors page.";
  }
  if (outcome === "already_used") {
    return "That pairing code was already used. Generate a new one if needed.";
  }
  if (outcome === "already_linked") {
    return "This Discord account is already paired with another Meowbert user.";
  }
  return "Pairing code not recognized. Generate a fresh code from the Connectors page.";
}

async function sendDiscordTextMessage(input: {
  botToken: string | null;
  channelId: string;
  text: string;
}): Promise<void> {
  if (!input.botToken || !input.text.trim()) {
    return;
  }

  await fetch(`https://discord.com/api/v10/channels/${input.channelId}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bot ${input.botToken}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      content: input.text.slice(0, 1900),
      allowed_mentions: {
        parse: []
      }
    })
  }).catch(() => {
    // Best-effort status messaging only.
  });
}

function resolveDiscordAuthorDisplayName(author: DiscordMessage["author"]): string | null {
  if (!author) {
    return null;
  }

  if (typeof author.global_name === "string" && author.global_name.trim().length > 0) {
    return author.global_name.trim();
  }

  if (typeof author.username === "string" && author.username.trim().length > 0) {
    return author.username.trim();
  }

  return null;
}

interface InboundSharedDiscordMessage {
  inboundMessageId: string;
  channelId: string;
  authorId: string;
  text: string;
  isDirectMessage: boolean;
  mentionsBot: boolean;
}

/** The message's ids and text, or null when the shared bot should ignore it outright. */
function readInboundSharedMessage(message: DiscordMessage, sharedBotUserId: string | null): InboundSharedDiscordMessage | null {
  const inboundMessageId = normalizeDiscordSnowflake(message.id);
  const channelId = normalizeDiscordSnowflake(message.channel_id);
  const authorId = normalizeDiscordSnowflake(message.author?.id);
  const rawText = typeof message.content === "string" ? message.content : "";
  const isBotMessage = message.author?.bot === true;
  const hasAttachments =
    Array.isArray(message.attachments) &&
    message.attachments.some((attachment) => typeof attachment.url === "string" && typeof attachment.filename === "string");

  if (!inboundMessageId || !channelId || !authorId || isBotMessage) {
    return null;
  }
  if (sharedBotUserId && authorId === sharedBotUserId) {
    return null;
  }

  const text = normalizeInboundMessageText(rawText, sharedBotUserId);
  if (!text && !hasAttachments) {
    return null;
  }

  return {
    inboundMessageId,
    channelId,
    authorId,
    text,
    isDirectMessage: typeof message.guild_id !== "string" || message.guild_id.length === 0,
    mentionsBot: sharedBotUserId ? messageMentionsBot(message, sharedBotUserId) : false
  };
}

/** Consumes a pairing code in the message, if any, and tells the sender how it went. */
async function replyToPairingCode(inbound: InboundSharedDiscordMessage, reply: (text: string) => Promise<void>): Promise<boolean> {
  if (!inbound.text) {
    return false;
  }

  const pairingAttempt = await consumeConnectorPairCodeForConnectorIfPresent({
    connectorType: "discord",
    externalUserId: inbound.authorId,
    messageText: inbound.text
  });
  if (pairingAttempt.handled) {
    await reply(buildPairingAttemptResponse(pairingAttempt.outcome));
  }
  return pairingAttempt.handled;
}

/** The channel's stored workspace context, dropped when its binding is gone, inactive or no longer shared. */
async function loadSharedChannelContext(channelId: string): Promise<ConnectorChatContext | null> {
  const storedContext = await getConnectorChatContext({
    connectorType: "discord",
    externalChatId: channelId,
    externalThreadId: ""
  });
  if (!storedContext) {
    return null;
  }

  const existingBinding = await getDiscordBindingById(storedContext.bindingId);
  const stillShared = existingBinding
    && existingBinding.status === "active"
    && resolveDiscordConnectionMode(existingBinding.config_json) === "shared";
  return stillShared ? storedContext : null;
}

/** The workspace context a plain message runs in, or null after explaining (when mentioned) why there is none. */
async function resolveMessageContext(
  scope: SharedDiscordChannelScope,
  mentionsBot: boolean
): Promise<ConnectorChatContext | null> {
  const context = await resolveChannelContextOrOnlyCandidate(scope);
  if (context) {
    return context;
  }

  if (scope.isDirectMessage && scope.candidates.length > 1) {
    await scope.reply("Multiple workspaces are available. Use /workspace list then /workspace use <slug>.");
  } else if (!scope.isDirectMessage && mentionsBot) {
    await scope.reply(scope.candidates.length > 1
      ? "This channel is not linked to a workspace yet. Run /workspace use <slug> here first."
      : "This Discord account is not authorized for a shared workspace in this channel yet.");
  }
  return null;
}

/** Senders may post when the channel is open, they are an admin, or the workspace is one of theirs. */
async function canSendInChannel(
  scope: SharedDiscordChannelScope,
  context: ConnectorChatContext,
  mentionsBot: boolean
): Promise<boolean> {
  const isSenderAuthorizedForWorkspace = scope.identity?.isSuperAdmin === true
    || scope.candidates.some((candidate) => candidate.bindingId === context.bindingId);
  if (context.discordAccessMode === "open" || isSenderAuthorizedForWorkspace) {
    return true;
  }

  if (mentionsBot) {
    await scope.reply("This channel is restricted. Ask an admin to run /open here or grant you access.");
  }
  return false;
}

export async function processSharedDiscordMessage(input: {
  message: DiscordMessage;
  sharedBotToken: string | null;
  sharedBotUserId: string | null;
}): Promise<DiscordMessageProcessResult> {
  const { message, sharedBotToken, sharedBotUserId } = input;
  const inbound = readInboundSharedMessage(message, sharedBotUserId);
  if (!inbound) {
    return { processed: false };
  }

  const { channelId, isDirectMessage, mentionsBot } = inbound;
  const reply = (text: string) => sendDiscordTextMessage({ botToken: sharedBotToken, channelId, text });
  if (await replyToPairingCode(inbound, reply)) {
    return { processed: false };
  }

  const command = inbound.text ? parseSharedCommand(inbound.text) : null;
  const existingContext = await loadSharedChannelContext(channelId);
  const channelIsOpen = existingContext?.discordAccessMode === "open";
  if (!command && !isDirectMessage && !channelIsOpen && sharedBotUserId && !mentionsBot) {
    return { processed: false };
  }

  const candidateResult = await listSharedWorkspaceCandidates({ connectorType: "discord", externalUserId: inbound.authorId });
  const scope: SharedDiscordChannelScope = {
    message,
    channelId,
    isDirectMessage,
    sharedBotUserId,
    identity: candidateResult.identity,
    candidates: candidateResult.candidates,
    existingContext,
    reply
  };
  if (command) {
    await runSharedDiscordCommand(command, scope);
    return { processed: false };
  }

  const activeContext = await resolveMessageContext(scope, mentionsBot);
  if (!activeContext || !(await canSendInChannel(scope, activeContext, mentionsBot))) {
    return { processed: false };
  }

  const binding = await getDiscordBindingById(activeContext.bindingId);
  if (!binding || binding.status !== "active") {
    return { processed: false };
  }

  const resolvedBinding =
    resolveDiscordConnectionMode(binding.config_json) === "shared"
      ? {
          ...binding,
          config_json: await syncDiscordBindingBotIdentityIfChanged({
            bindingId: binding.id,
            currentConfigJson: binding.config_json,
            activeBotUserId: sharedBotUserId
          })
        }
      : binding;
  const actorUserId = candidateResult.identity?.userId;
  if (!actorUserId) {
    await reply("Pair your Discord account before sending shared-workspace task requests.");
    return { processed: false };
  }

  return processAuthorizedDiscordMessageForBinding({
    binding: resolvedBinding,
    inboundMessageId: inbound.inboundMessageId,
    channelId,
    replyToText: typeof message.referenced_message?.content === "string" ? message.referenced_message.content : null,
    text: inbound.text,
    attachments: message.attachments,
    actorUserId,
    botTokenOverride: sharedBotToken,
    expectedConnectionMode: "shared",
    receivedByBotUserId: sharedBotUserId,
    messageMetadata: {
      authorId: inbound.authorId,
      authorDisplayName: resolveDiscordAuthorDisplayName(message.author),
      guildId: isDirectMessage ? null : normalizeDiscordSnowflake(message.guild_id),
      receivedAt: normalizeIsoTimestamp(message.timestamp)
    }
  });
}
