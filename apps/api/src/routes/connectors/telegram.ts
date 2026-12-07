import { z } from "zod";
import type { FastifyPluginAsync, FastifyReply } from "fastify";
import { config } from "../../lib/config.js";
import {
  getTelegramBindingById,
  processTelegramUpdateForBinding,
  type TelegramUpdate
} from "../../services/connectors/telegram/index.js";
import { processSharedTelegramUpdate } from "../../services/connectors/telegram/telegram-shared.js";
import {
  activateTelegramIngest,
  saveCustomTelegramBinding,
  saveSharedTelegramBinding,
  verifyTelegramBotToken,
  type TelegramBindingSettings
} from "../../services/connectors/telegram/telegram-binding-setup.js";
import { getSharedConnectorSetting } from "../../services/connectors/shared-connectors.js";
import { assertWorkspaceOwner } from "../../services/workspaces/workspace-access.js";
import { normalizeConnectorAgentId } from "../../services/connectors/connector-agent.js";
import { normalizeConnectorToolOptionsConfig } from "../../services/connectors/connector-tools.js";
import { isEnvironmentMemoryEnabled } from "../../services/environments/environment-memory.js";
import { workspaceParams, buildTelegramWebhookUrl, connectorToolOptionsSchema } from "./shared.js";

const telegramBindingBodySchema = z.object({
  connectionMode: z.enum(["custom", "shared"]).default("custom"),
  botToken: z.string().optional(),
  defaultEnvironmentId: z.string().uuid().optional(),
  mode: z.enum(["webhook", "polling"]).default("webhook"),
  agentId: z.string().max(200).nullable().optional(),
  tools: connectorToolOptionsSchema.optional(),
  prefixEnabled: z.boolean().default(true),
  keywordEnabled: z.boolean().default(true),
  llmFallbackEnabled: z.boolean().default(true)
});

type TelegramBindingBody = z.infer<typeof telegramBindingBodySchema>;

async function resolveTelegramBindingSettings(body: TelegramBindingBody): Promise<TelegramBindingSettings> {
  const memoryEnabled = body.defaultEnvironmentId ? await isEnvironmentMemoryEnabled(body.defaultEnvironmentId) : false;
  return {
    defaultEnvironmentId: body.defaultEnvironmentId,
    agentId: normalizeConnectorAgentId(body.agentId),
    tools: normalizeConnectorToolOptionsConfig(body.tools, memoryEnabled),
    prefixEnabled: body.prefixEnabled,
    keywordEnabled: body.keywordEnabled,
    llmFallbackEnabled: body.llmFallbackEnabled
  };
}

async function connectSharedTelegramBot(reply: FastifyReply, workspaceId: string, settings: TelegramBindingSettings) {
  const sharedSetting = await getSharedConnectorSetting("telegram");
  if (!sharedSetting.enabled || !sharedSetting.hasToken) {
    return reply.status(409).send({
      error: "Shared Telegram bot is not enabled by the platform admin"
    });
  }

  const bindingId = await saveSharedTelegramBinding(workspaceId, settings);
  return reply.send({
    id: bindingId,
    webhookUrl: null,
    mode: "shared",
    bot: sharedSetting.botUserId
      ? {
          id: Number.parseInt(sharedSetting.botUserId, 10) || null,
          username: null,
          firstName: null
        }
      : null
  });
}

async function connectCustomTelegramBot(reply: FastifyReply, workspaceId: string, body: TelegramBindingBody, settings: TelegramBindingSettings) {
  const botToken = (body.botToken ?? "").trim();
  if (!botToken) {
    return reply.status(400).send({ error: "Telegram bot token is required for custom mode" });
  }

  const verified = await verifyTelegramBotToken(botToken);
  if (!verified.ok) {
    return reply.status(verified.statusCode).send({ error: verified.error });
  }

  const mode = body.mode;
  const { bindingId, webhookSecret } = await saveCustomTelegramBinding({ workspaceId, botToken, mode, settings });
  const webhookUrl = buildTelegramWebhookUrl(bindingId);
  const activation = await activateTelegramIngest({ bindingId, botToken, mode, webhookUrl, webhookSecret });
  if (!activation.ok) {
    return reply.status(502).send({ error: activation.error, id: bindingId, webhookUrl });
  }

  return reply.send({
    id: bindingId,
    webhookUrl,
    mode,
    bot: {
      id: verified.bot.id,
      username: verified.bot.username ?? null,
      firstName: verified.bot.first_name ?? null
    }
  });
}

function extractWebhookSecretHeader(headers: Record<string, unknown>): string | null {
  const headerValue = headers["x-telegram-bot-api-secret-token"];
  if (typeof headerValue === "string" && headerValue.trim().length > 0) {
    return headerValue.trim();
  }
  if (Array.isArray(headerValue)) {
    const first = headerValue.find((entry) => typeof entry === "string" && entry.trim().length > 0);
    return typeof first === "string" ? first.trim() : null;
  }
  return null;
}

export const telegramConnectorRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.post(
    "/api/workspaces/:wsId/connectors/telegram",
    { preHandler: fastify.authenticate },
    async (request, reply) => {
      if (!config.connectors.telegram.enabled) {
        return reply.status(400).send({ error: "Telegram connector is disabled on this server" });
      }

      const params = workspaceParams.parse(request.params);
      await assertWorkspaceOwner(params.wsId, request.user.id);

      const body = telegramBindingBodySchema.parse(request.body);
      const settings = await resolveTelegramBindingSettings(body);
      return body.connectionMode === "shared"
        ? connectSharedTelegramBot(reply, params.wsId, settings)
        : connectCustomTelegramBot(reply, params.wsId, body, settings);
    }
  );

  fastify.post("/api/connectors/telegram/shared/webhook", async (request, reply) => {
    if (!config.connectors.telegram.enabled) {
      return reply.status(404).send({ error: "Telegram connector is disabled" });
    }

    const sharedSetting = await getSharedConnectorSetting("telegram");
    if (!sharedSetting.enabled || !sharedSetting.hasToken) {
      return reply.status(404).send({ error: "Shared Telegram connector is not active" });
    }
    if (sharedSetting.telegramIngestMode !== "webhook") {
      return reply.status(409).send({ error: "Shared Telegram connector is not in webhook mode" });
    }
    if (sharedSetting.telegramWebhookSecret) {
      const secretHeader = extractWebhookSecretHeader(request.headers as Record<string, unknown>);
      if (secretHeader !== sharedSetting.telegramWebhookSecret) {
        return reply.status(403).send({ error: "Invalid Telegram webhook secret" });
      }
    }

    const update = request.body as TelegramUpdate;
    const processed = await processSharedTelegramUpdate({
      update,
      sharedBotToken: sharedSetting.botToken
    });
    if (!processed.processed) {
      return reply.send({ ok: true });
    }

    return reply.send({
      ok: true,
      taskId: processed.taskId,
      environmentId: processed.environmentId,
      action: processed.action
    });
  });

  fastify.post("/api/connectors/telegram/:bindingId/webhook", async (request, reply) => {
    if (!config.connectors.telegram.enabled) {
      return reply.status(404).send({ error: "Telegram connector is disabled" });
    }

    const params = z.object({ bindingId: z.string().uuid() }).parse(request.params);
    const update = request.body as TelegramUpdate;
    const binding = await getTelegramBindingById(params.bindingId);
    if (!binding || binding.status !== "active") {
      return reply.status(404).send({ error: "Binding not found" });
    }
    const modeRaw = binding.config_json.mode;
    if (modeRaw === "shared") {
      return reply.status(409).send({ error: "Binding is configured for shared mode" });
    }
    const mode = modeRaw === "polling" ? "polling" : "webhook";
    if (mode !== "webhook") {
      return reply.status(409).send({ error: "Binding is not in webhook mode" });
    }
    const webhookSecret =
      typeof binding.config_json.webhookSecret === "string" && binding.config_json.webhookSecret.trim().length > 0
        ? binding.config_json.webhookSecret.trim()
        : null;
    if (webhookSecret) {
      const secretHeader = extractWebhookSecretHeader(request.headers as Record<string, unknown>);
      if (secretHeader !== webhookSecret) {
        return reply.status(403).send({ error: "Invalid Telegram webhook secret" });
      }
    }

    const processed = await processTelegramUpdateForBinding(binding, update);
    if (!processed.processed) {
      return reply.send({ ok: true });
    }

    return reply.send({
      ok: true,
      taskId: processed.taskId,
      environmentId: processed.environmentId,
      action: processed.action
    });
  });
};
