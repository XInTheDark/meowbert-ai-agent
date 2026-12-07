import { loadBotConnectorTarget, type BotConnectorTarget } from "./bot-connector-target.js";
import {
  attemptDelivery,
  deliveryFailed,
  deliverySent,
  deliverySkipped,
  sendChunks,
  splitTextIntoChunks,
  upsertOutboundMessageLink,
  type ConnectorDeliveryResult
} from "./connector-delivery.js";

const DISCORD_MAX_MESSAGE_LENGTH = 1900;

interface DiscordSendResponse {
  id?: string;
  message?: string;
}

export type NotificationDeliveryResult = ConnectorDeliveryResult<"discord">;

function normalizeDiscordSnowflake(input: unknown): string | null {
  if (typeof input !== "string" || !/^\d+$/.test(input)) {
    return null;
  }

  return input;
}

/** Posts one message to the channel and returns its id. */
async function postDiscordMessage(target: BotConnectorTarget, content: string): Promise<string | null> {
  const response = await fetch(
    `https://discord.com/api/v10/channels/${target.externalChatId}/messages`,
    {
      method: "POST",
      headers: {
        authorization: `Bot ${target.botToken}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({
        content,
        allowed_mentions: {
          parse: []
        }
      })
    }
  );

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error("Discord create message returned invalid JSON");
  }

  if (!response.ok) {
    const discordResponse = parsed as DiscordSendResponse | null;
    throw new Error(
      discordResponse && typeof discordResponse.message === "string"
        ? discordResponse.message
        : `Discord create message failed with HTTP ${response.status}`
    );
  }

  return normalizeDiscordSnowflake((parsed as DiscordSendResponse).id);
}

export async function sendDiscordResultIfNeeded(
  taskId: string,
  connectorContextId: string | null,
  text: string
): Promise<NotificationDeliveryResult> {
  if (!connectorContextId) {
    return deliverySkipped("discord", "Missing connector context.");
  }

  const loaded = await loadBotConnectorTarget("discord", connectorContextId);
  if ("result" in loaded) {
    return loaded.result;
  }

  return attemptDelivery({
    channel: "discord",
    taskId,
    errorKey: "discordError",
    deliver: async () => {
      const chunks = splitTextIntoChunks(text, DISCORD_MAX_MESSAGE_LENGTH);
      const lastOutboundMessageId = await sendChunks(chunks, (chunk) => postDiscordMessage(loaded.target, chunk));
      if (!lastOutboundMessageId) {
        return deliveryFailed("discord", "Discord accepted message without returning a message id.");
      }

      await upsertOutboundMessageLink({ threadId: connectorContextId, externalMessageId: lastOutboundMessageId, taskId });
      return deliverySent("discord", lastOutboundMessageId);
    }
  });
}
