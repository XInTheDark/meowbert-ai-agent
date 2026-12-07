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

const TELEGRAM_MAX_MESSAGE_LENGTH = 3500;

interface TelegramSentMessage {
  message_id?: number;
}

interface TelegramSendResponse {
  ok: boolean;
  description?: string;
  result?: TelegramSentMessage;
}

export type NotificationDeliveryResult = ConnectorDeliveryResult<"telegram">;

function parseTelegramMessageId(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const candidate = payload as { message_id?: unknown };
  if (typeof candidate.message_id !== "number" || !Number.isInteger(candidate.message_id)) {
    return null;
  }

  return String(candidate.message_id);
}

/** Sends one message to the chat (and forum topic, when the thread has one) and returns its id. */
async function postTelegramMessage(target: BotConnectorTarget, text: string): Promise<string | null> {
  const payload: Record<string, unknown> = {
    chat_id: target.externalChatId,
    text
  };

  if (target.externalThreadId) {
    payload.message_thread_id = Number(target.externalThreadId);
  }

  const response = await fetch(`https://api.telegram.org/bot${target.botToken}/sendMessage`, {
    method: "POST",
    headers: {
      "content-type": "application/json"
    },
    body: JSON.stringify(payload)
  });

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new Error("Telegram sendMessage returned invalid JSON");
  }

  if (!parsed || typeof parsed !== "object" || !("ok" in parsed)) {
    throw new Error("Telegram sendMessage returned unexpected payload");
  }

  const telegramResponse = parsed as TelegramSendResponse;
  if (!response.ok || telegramResponse.ok !== true) {
    throw new Error(telegramResponse.description ?? `Telegram sendMessage failed with HTTP ${response.status}`);
  }

  return parseTelegramMessageId(telegramResponse.result);
}

export async function sendTelegramResultIfNeeded(
  taskId: string,
  connectorContextId: string | null,
  text: string
): Promise<NotificationDeliveryResult> {
  if (!connectorContextId) {
    return deliverySkipped("telegram", "Missing connector context.");
  }

  const loaded = await loadBotConnectorTarget("telegram", connectorContextId);
  if ("result" in loaded) {
    return loaded.result;
  }

  return attemptDelivery({
    channel: "telegram",
    taskId,
    errorKey: "telegramError",
    deliver: async () => {
      const chunks = splitTextIntoChunks(text, TELEGRAM_MAX_MESSAGE_LENGTH);
      const lastOutboundMessageId = await sendChunks(chunks, (chunk) => postTelegramMessage(loaded.target, chunk));
      if (!lastOutboundMessageId) {
        return deliveryFailed("telegram", "Telegram accepted message without returning a message id.");
      }

      await upsertOutboundMessageLink({ threadId: connectorContextId, externalMessageId: lastOutboundMessageId, taskId });
      return deliverySent("telegram", lastOutboundMessageId);
    }
  });
}
