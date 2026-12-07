import { randomBytes } from "node:crypto";
import { query } from "../../../lib/db.js";
import type { ConnectorToolOptionsConfig } from "../connector-tools.js";

export interface TelegramBotInfo {
  id: number;
  is_bot: boolean;
  first_name?: string;
  username?: string;
}

interface TelegramApiResponse<T> {
  ok: boolean;
  description?: string;
  result?: T;
}

export type TelegramIngestMode = "webhook" | "polling";

/** Workspace choices stored on a Telegram binding, whichever bot it connects through. */
export interface TelegramBindingSettings {
  defaultEnvironmentId: string | undefined;
  agentId: string | null;
  tools: ConnectorToolOptionsConfig;
  prefixEnabled: boolean;
  keywordEnabled: boolean;
  llmFallbackEnabled: boolean;
}

async function callTelegramApi<T>(
  botToken: string,
  method: string,
  payload?: Record<string, unknown>
): Promise<TelegramApiResponse<T>> {
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: payload ? "POST" : "GET",
    headers: payload
      ? {
          "content-type": "application/json"
        }
      : undefined,
    body: payload ? JSON.stringify(payload) : undefined
  });

  let parsedBody: unknown;
  try {
    parsedBody = await response.json();
  } catch {
    return {
      ok: false,
      description: `Telegram API ${method} returned an invalid response`
    };
  }

  if (!parsedBody || typeof parsedBody !== "object" || !("ok" in parsedBody)) {
    return {
      ok: false,
      description: `Telegram API ${method} returned an unexpected payload`
    };
  }

  const telegramPayload = parsedBody as TelegramApiResponse<T>;
  if (!response.ok || telegramPayload.ok !== true) {
    return {
      ok: false,
      description:
        telegramPayload.description ??
        `Telegram API ${method} failed with HTTP ${response.status}`
    };
  }

  return telegramPayload;
}

async function upsertTelegramBinding(workspaceId: string, status: "active" | "setup_pending", connectorConfig: Record<string, unknown>): Promise<string> {
  const result = await query<{ id: string }>(
    `INSERT INTO connector_bindings (workspace_id, type, status, config_json)
     VALUES ($1, 'telegram', $3, $2::jsonb)
     ON CONFLICT (workspace_id, type)
     DO UPDATE SET
       status = EXCLUDED.status,
       config_json = EXCLUDED.config_json,
       updated_at = now()
     RETURNING id`,
    [workspaceId, JSON.stringify(connectorConfig), status]
  );
  return result.rows[0].id;
}

async function setTelegramBindingStatus(bindingId: string, status: "active" | "error"): Promise<void> {
  await query(
    `UPDATE connector_bindings
        SET status = $2,
            updated_at = now()
      WHERE id = $1`,
    [bindingId, status]
  );
}

/** A shared binding talks through the platform bot, so it is active as soon as it is saved. */
export function saveSharedTelegramBinding(workspaceId: string, settings: TelegramBindingSettings): Promise<string> {
  return upsertTelegramBinding(workspaceId, "active", {
    connectionMode: "shared",
    defaultEnvironmentId: settings.defaultEnvironmentId,
    mode: "shared",
    agentId: settings.agentId,
    tools: settings.tools,
    prefixEnabled: settings.prefixEnabled,
    keywordEnabled: settings.keywordEnabled,
    llmFallbackEnabled: settings.llmFallbackEnabled
  });
}

/** Asks Telegram who the token belongs to; a rejected token is a 400, an unreachable API a 502. */
export async function verifyTelegramBotToken(
  botToken: string
): Promise<{ ok: true; bot: TelegramBotInfo } | { ok: false; statusCode: 400 | 502; error: string }> {
  try {
    const getMeResponse = await callTelegramApi<TelegramBotInfo>(botToken, "getMe");
    if (!getMeResponse.ok || !getMeResponse.result) {
      return { ok: false, statusCode: 400, error: getMeResponse.description ?? "Invalid Telegram bot token" };
    }
    return { ok: true, bot: getMeResponse.result };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, statusCode: 502, error: `Telegram bot validation failed: ${message}` };
  }
}

/**
 * Keeps the binding's webhook secret across saves, and its polling offset while the bot token stays the same,
 * so reconnecting neither breaks the webhook nor replays old updates.
 */
async function loadCustomBindingCarryOver(workspaceId: string, botToken: string): Promise<{ webhookSecret: string; lastUpdateId: number | null }> {
  const existingBindingRes = await query<{ config_json: Record<string, unknown> }>(
    `SELECT config_json
       FROM connector_bindings
      WHERE workspace_id = $1
        AND type = 'telegram'`,
    [workspaceId]
  );
  const existingConfig = existingBindingRes.rows[0]?.config_json;
  const existingLastUpdateId =
    typeof existingConfig?.lastUpdateId === "number" && Number.isInteger(existingConfig.lastUpdateId)
      ? existingConfig.lastUpdateId
      : null;
  const existingBotToken = typeof existingConfig?.botToken === "string" ? existingConfig.botToken : null;
  const existingWebhookSecret = typeof existingConfig?.webhookSecret === "string" ? existingConfig.webhookSecret : null;
  return {
    webhookSecret: existingWebhookSecret ?? randomBytes(24).toString("hex"),
    lastUpdateId: existingBotToken === botToken ? existingLastUpdateId : null
  };
}

/** Saves a binding for the workspace's own bot; it stays pending until its ingest mode is set up with Telegram. */
export async function saveCustomTelegramBinding(input: {
  workspaceId: string;
  botToken: string;
  mode: TelegramIngestMode;
  settings: TelegramBindingSettings;
}): Promise<{ bindingId: string; webhookSecret: string }> {
  const carryOver = await loadCustomBindingCarryOver(input.workspaceId, input.botToken);
  const bindingId = await upsertTelegramBinding(input.workspaceId, "setup_pending", {
    connectionMode: "custom",
    botToken: input.botToken,
    webhookSecret: carryOver.webhookSecret,
    defaultEnvironmentId: input.settings.defaultEnvironmentId,
    mode: input.mode,
    agentId: input.settings.agentId,
    tools: input.settings.tools,
    prefixEnabled: input.settings.prefixEnabled,
    keywordEnabled: input.settings.keywordEnabled,
    llmFallbackEnabled: input.settings.llmFallbackEnabled,
    ...(carryOver.lastUpdateId !== null ? { lastUpdateId: carryOver.lastUpdateId } : {})
  });
  return { bindingId, webhookSecret: carryOver.webhookSecret };
}

async function registerTelegramIngest(input: { botToken: string; mode: TelegramIngestMode; webhookUrl: string; webhookSecret: string }): Promise<void> {
  if (input.mode === "webhook") {
    const setWebhookResponse = await callTelegramApi<boolean>(input.botToken, "setWebhook", {
      url: input.webhookUrl,
      secret_token: input.webhookSecret
    });
    if (!setWebhookResponse.ok || setWebhookResponse.result !== true) {
      throw new Error(setWebhookResponse.description ?? "Unable to register webhook");
    }
    return;
  }

  const deleteWebhookResponse = await callTelegramApi<boolean>(input.botToken, "deleteWebhook", {
    drop_pending_updates: false
  });
  if (!deleteWebhookResponse.ok || deleteWebhookResponse.result !== true) {
    throw new Error(deleteWebhookResponse.description ?? "Unable to enable polling mode");
  }
}

/**
 * Points Telegram at the webhook, or clears the webhook so the poller can fetch updates, then marks the binding
 * active. A failure marks it as errored and returns the reason.
 */
export async function activateTelegramIngest(input: {
  bindingId: string;
  botToken: string;
  mode: TelegramIngestMode;
  webhookUrl: string;
  webhookSecret: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await registerTelegramIngest(input);
    await setTelegramBindingStatus(input.bindingId, "active");
    return { ok: true };
  } catch (error) {
    await setTelegramBindingStatus(input.bindingId, "error");
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      error: input.mode === "webhook" ? `Telegram webhook setup failed: ${message}` : `Telegram polling setup failed: ${message}`
    };
  }
}
