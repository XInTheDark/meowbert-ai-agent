import { query } from "../../lib/db.js";
import { deliveryFailed, deliverySkipped, type ConnectorDeliveryResult } from "./connector-delivery.js";

type BotConnectorType = "discord" | "telegram";

interface BotBindingConfig {
  botToken?: string;
  connectionMode?: "custom" | "shared";
}

/** Where a chat-bot connector thread replies, and the bot token to reply with. */
export interface BotConnectorTarget {
  externalChatId: string;
  externalThreadId: string | null;
  botToken: string;
}

const CONNECTOR_LABELS: Record<BotConnectorType, string> = {
  discord: "Discord",
  telegram: "Telegram"
};

/** A shared binding uses the platform's shared bot, but only while the admin keeps it enabled. */
async function loadSharedBotToken(connectorType: BotConnectorType): Promise<string | undefined> {
  const sharedRes = await query<{ bot_token: string | null; enabled: boolean }>(
    `SELECT bot_token, enabled
       FROM shared_connector_settings
      WHERE connector_type = $1
      LIMIT 1`,
    [connectorType]
  );
  if ((sharedRes.rowCount ?? 0) > 0 && sharedRes.rows[0].enabled) {
    return sharedRes.rows[0].bot_token ?? undefined;
  }
  return undefined;
}

/** Resolves the thread's chat and bot token, or the skipped/failed result explaining why it cannot be reached. */
export async function loadBotConnectorTarget<TConnector extends BotConnectorType>(
  connectorType: TConnector,
  connectorContextId: string
): Promise<{ target: BotConnectorTarget } | { result: ConnectorDeliveryResult<TConnector> }> {
  const label = CONNECTOR_LABELS[connectorType];
  const threadRes = await query<{ external_chat_id: string; external_thread_id: string | null; binding_id: string }>(
    `SELECT ct.external_chat_id, ct.external_thread_id, ct.binding_id
       FROM connector_threads ct
       JOIN connector_bindings cb ON cb.id = ct.binding_id
      WHERE ct.id = $1
        AND cb.type = $2`,
    [connectorContextId, connectorType]
  );
  if ((threadRes.rowCount ?? 0) === 0) {
    return { result: deliverySkipped(connectorType, `No ${label} connector thread found.`) };
  }

  const thread = threadRes.rows[0];
  const bindingRes = await query<{ config_json: BotBindingConfig }>(
    `SELECT config_json
       FROM connector_bindings
      WHERE id = $1
        AND type = $2`,
    [thread.binding_id, connectorType]
  );
  if ((bindingRes.rowCount ?? 0) === 0) {
    return { result: deliverySkipped(connectorType, `No ${label} binding found for thread.`) };
  }

  const bindingConfig = bindingRes.rows[0].config_json;
  const isShared = bindingConfig.connectionMode === "shared";
  const botToken = isShared ? await loadSharedBotToken(connectorType) : bindingConfig.botToken;
  if (!botToken) {
    return { result: deliveryFailed(connectorType, isShared ? `Shared ${label} bot token is missing.` : `${label} bot token is missing.`) };
  }

  return { target: { externalChatId: thread.external_chat_id, externalThreadId: thread.external_thread_id, botToken } };
}
