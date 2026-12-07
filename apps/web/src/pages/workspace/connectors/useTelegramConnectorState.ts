import { useState } from "react";
import type { TaskToolOptions } from "../../../lib/types";
import type { ConnectorBinding } from "./workspaceConnectorsTypes";

/** Loaded Telegram binding plus the setup form's draft values. */
export function useTelegramConnectorState(defaultToolOptions: TaskToolOptions) {
  const [telegramConnector, setTelegramConnector] = useState<ConnectorBinding | null>(null);
  const [telegramConnectionMode, setTelegramConnectionMode] = useState<"custom" | "shared">("custom");
  const [telegramBotToken, setTelegramBotToken] = useState("");
  const [telegramMode, setTelegramMode] = useState<"webhook" | "polling">("webhook");
  const [telegramDefaultEnvironmentId, setTelegramDefaultEnvironmentId] = useState("");
  const [telegramAgentId, setTelegramAgentId] = useState<string | null>(null);
  const [telegramTools, setTelegramTools] = useState<TaskToolOptions>(defaultToolOptions);
  const [telegramPrefixEnabled, setTelegramPrefixEnabled] = useState(true);
  const [telegramKeywordEnabled, setTelegramKeywordEnabled] = useState(true);
  const [telegramLlmFallbackEnabled, setTelegramLlmFallbackEnabled] = useState(true);
  const [lastSetupWebhookUrl, setLastSetupWebhookUrl] = useState<string | null>(null);

  return {
    telegramConnector,
    setTelegramConnector,
    telegramConnectionMode,
    setTelegramConnectionMode,
    telegramBotToken,
    setTelegramBotToken,
    telegramMode,
    setTelegramMode,
    telegramDefaultEnvironmentId,
    setTelegramDefaultEnvironmentId,
    telegramAgentId,
    setTelegramAgentId,
    telegramTools,
    setTelegramTools,
    telegramPrefixEnabled,
    setTelegramPrefixEnabled,
    telegramKeywordEnabled,
    setTelegramKeywordEnabled,
    telegramLlmFallbackEnabled,
    setTelegramLlmFallbackEnabled,
    lastSetupWebhookUrl,
    setLastSetupWebhookUrl
  };
}
