import {
  findSharedWorkspaceBindingBySlug,
  grantConnectorExternalAccess,
  revokeConnectorExternalAccess,
  upsertConnectorChatContext,
  type ConnectorChatContext,
  type ExternalConnectorIdentity,
  type SharedWorkspaceCandidate
} from "../shared-connector-chat.js";
import type { DiscordMessage } from "./index.js";

export type DiscordSharedCommand =
  | { command: "workspace_list" }
  | { command: "workspace_use"; slug: string }
  | { command: "open" }
  | { command: "close" }
  | { command: "pair" }
  | { command: "unpair" };

/** Everything a shared-bot command needs about the channel it was sent in and who sent it. */
export interface SharedDiscordChannelScope {
  message: DiscordMessage;
  channelId: string;
  isDirectMessage: boolean;
  sharedBotUserId: string | null;
  identity: ExternalConnectorIdentity | null;
  candidates: SharedWorkspaceCandidate[];
  /** The channel's workspace context, when it still points at an active shared binding. */
  existingContext: ConnectorChatContext | null;
  reply: (text: string) => Promise<void>;
}

const ADMIN_ONLY_REPLY = "Only mapped Meowbert admins can run this command.";

export function normalizeDiscordSnowflake(input: unknown): string | null {
  if (typeof input !== "string" || !/^\d+$/.test(input)) {
    return null;
  }

  return input;
}

function parseWorkspaceCommand(parts: string[]): DiscordSharedCommand | null {
  const action = (parts[1] ?? "").toLowerCase();
  if (action === "list") {
    return { command: "workspace_list" };
  }
  if (action === "use") {
    const slug = parts[2]?.trim();
    return slug ? { command: "workspace_use", slug } : null;
  }
  return null;
}

export function parseSharedCommand(text: string): DiscordSharedCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) {
    return null;
  }

  const parts = trimmed.split(/\s+/).filter((part) => part.length > 0);
  if (parts.length === 0) {
    return null;
  }

  const head = parts[0].toLowerCase();
  if (head === "/open" || head === "/close" || head === "/pair" || head === "/unpair") {
    return { command: head.slice(1) as "open" | "close" | "pair" | "unpair" };
  }
  return head === "/workspace" ? parseWorkspaceCommand(parts) : null;
}

function formatWorkspaceListMessage(workspaces: Array<{ workspaceSlug: string; workspaceName: string }>): string {
  if (workspaces.length === 0) {
    return "No shared Discord workspaces are available for this account yet.";
  }

  const list = workspaces
    .map((workspace) => `- ${workspace.workspaceSlug} (${workspace.workspaceName})`)
    .join("\n");
  return `Accessible workspaces:\n${list}`;
}

function findTargetMentionedUserId(message: DiscordMessage, botUserId: string | null): string | null {
  const mentions = Array.isArray(message.mentions) ? message.mentions : [];
  for (const mention of mentions) {
    const mentionId = normalizeDiscordSnowflake(mention?.id);
    if (!mentionId) {
      continue;
    }
    if (botUserId && mentionId === botUserId) {
      continue;
    }
    return mentionId;
  }

  return null;
}

function isWorkspaceAdmin(scope: SharedDiscordChannelScope): boolean {
  return scope.identity?.isSuperAdmin === true;
}

/** The channel's context, or a new restricted one when the sender has exactly one shared workspace. */
export async function resolveChannelContextOrOnlyCandidate(scope: SharedDiscordChannelScope): Promise<ConnectorChatContext | null> {
  if (scope.existingContext || scope.candidates.length !== 1) {
    return scope.existingContext;
  }

  const onlyCandidate = scope.candidates[0];
  return upsertConnectorChatContext({
    connectorType: "discord",
    externalChatId: scope.channelId,
    externalThreadId: "",
    bindingId: onlyCandidate.bindingId,
    workspaceId: onlyCandidate.workspaceId,
    discordAccessMode: "restricted",
    updatedByUserId: scope.identity?.userId ?? null
  });
}

async function useWorkspace(scope: SharedDiscordChannelScope, slug: string): Promise<void> {
  if (!scope.isDirectMessage && !isWorkspaceAdmin(scope)) {
    await scope.reply("Only mapped Meowbert admins can change workspace context in server channels.");
    return;
  }

  const targetBinding = await findSharedWorkspaceBindingBySlug({ connectorType: "discord", workspaceSlug: slug });
  if (!targetBinding) {
    await scope.reply("Workspace not found or Discord shared connector is not enabled for that workspace.");
    return;
  }

  const isAllowed = isWorkspaceAdmin(scope)
    || scope.candidates.some((candidate) => candidate.bindingId === targetBinding.bindingId);
  if (!isAllowed) {
    await scope.reply("This Discord account is not authorized for that workspace.");
    return;
  }

  await upsertConnectorChatContext({
    connectorType: "discord",
    externalChatId: scope.channelId,
    externalThreadId: "",
    bindingId: targetBinding.bindingId,
    workspaceId: targetBinding.workspaceId,
    discordAccessMode: scope.existingContext?.discordAccessMode ?? "restricted",
    updatedByUserId: scope.identity?.userId ?? null
  });
  await scope.reply(`Workspace set to ${targetBinding.workspaceSlug}.`);
}

/** `/open` lets anyone in a server channel talk to the bot; `/close` returns to pairing and grants. */
async function setChannelAccess(scope: SharedDiscordChannelScope, accessMode: "open" | "restricted"): Promise<void> {
  if (!isWorkspaceAdmin(scope)) {
    await scope.reply(ADMIN_ONLY_REPLY);
    return;
  }
  if (scope.isDirectMessage) {
    await scope.reply("This command is only available in server channels.");
    return;
  }

  const targetContext = await resolveChannelContextOrOnlyCandidate(scope);
  if (!targetContext) {
    await scope.reply("Workspace context is not set for this channel. Use @Meowbert /workspace use <slug> first.");
    return;
  }

  await upsertConnectorChatContext({
    connectorType: "discord",
    externalChatId: scope.channelId,
    externalThreadId: "",
    bindingId: targetContext.bindingId,
    workspaceId: targetContext.workspaceId,
    discordAccessMode: accessMode,
    updatedByUserId: scope.identity?.userId ?? null
  });
  await scope.reply(accessMode === "open"
    ? "Channel opened. Anyone in this channel can chat with Meowbert."
    : "Channel closed. Access now follows pairing/grant rules.");
}

/** `/pair @user` grants the mentioned user access to the channel's workspace; `/unpair @user` revokes it. */
async function setUserAccess(scope: SharedDiscordChannelScope, grant: boolean): Promise<void> {
  if (!isWorkspaceAdmin(scope)) {
    await scope.reply(ADMIN_ONLY_REPLY);
    return;
  }

  const targetContext = await resolveChannelContextOrOnlyCandidate(scope);
  if (!targetContext) {
    await scope.reply("Workspace context is not set for this chat. Use /workspace use <slug> first.");
    return;
  }

  const targetUserId = findTargetMentionedUserId(scope.message, scope.sharedBotUserId);
  if (!targetUserId) {
    await scope.reply("Mention a Discord user: /pair @user or /unpair @user");
    return;
  }

  if (grant) {
    await grantConnectorExternalAccess({
      bindingId: targetContext.bindingId,
      workspaceId: targetContext.workspaceId,
      externalUserId: targetUserId,
      grantedByUserId: scope.identity?.userId ?? null
    });
    await scope.reply("User granted access for this workspace.");
    return;
  }

  const removed = await revokeConnectorExternalAccess({ bindingId: targetContext.bindingId, externalUserId: targetUserId });
  await scope.reply(removed ? "User access revoked for this workspace." : "No direct grant found for that user.");
}

/** Runs a shared-bot slash command; workspace commands are ignored for senders with no workspace. */
export async function runSharedDiscordCommand(command: DiscordSharedCommand, scope: SharedDiscordChannelScope): Promise<void> {
  const canUseWorkspaceCommands = isWorkspaceAdmin(scope) || scope.candidates.length > 0;
  switch (command.command) {
    case "workspace_list":
      if (canUseWorkspaceCommands) await scope.reply(formatWorkspaceListMessage(scope.candidates));
      return;
    case "workspace_use":
      if (canUseWorkspaceCommands) await useWorkspace(scope, command.slug);
      return;
    case "open":
    case "close":
      await setChannelAccess(scope, command.command === "open" ? "open" : "restricted");
      return;
    case "pair":
    case "unpair":
      await setUserAccess(scope, command.command === "pair");
  }
}
