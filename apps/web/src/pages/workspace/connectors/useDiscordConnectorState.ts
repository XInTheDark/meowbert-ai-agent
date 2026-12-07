import { useState } from "react";
import type { TaskToolOptions } from "../../../lib/types";
import type { ConnectorBinding } from "./workspaceConnectorsTypes";

/** Loaded Discord binding plus the setup form's draft values. */
export function useDiscordConnectorState(defaultToolOptions: TaskToolOptions) {
  const [discordConnector, setDiscordConnector] = useState<ConnectorBinding | null>(null);
  const [discordConnectionMode, setDiscordConnectionMode] = useState<"custom" | "shared">("custom");
  const [discordBotToken, setDiscordBotToken] = useState("");
  const [discordDefaultEnvironmentId, setDiscordDefaultEnvironmentId] = useState("");
  const [discordAgentId, setDiscordAgentId] = useState<string | null>(null);
  const [discordTools, setDiscordTools] = useState<TaskToolOptions>(defaultToolOptions);
  const [discordPrefixEnabled, setDiscordPrefixEnabled] = useState(true);
  const [discordKeywordEnabled, setDiscordKeywordEnabled] = useState(true);
  const [discordLlmFallbackEnabled, setDiscordLlmFallbackEnabled] = useState(true);
  const [discordChannelHistoryEnabled, setDiscordChannelHistoryEnabled] = useState(false);
  const [discordChannelHistoryMaxCharsDraft, setDiscordChannelHistoryMaxCharsDraft] = useState("");
  const [discordChannelHistoryIncludePinnedMessages, setDiscordChannelHistoryIncludePinnedMessages] = useState(true);

  return {
    discordConnector,
    setDiscordConnector,
    discordConnectionMode,
    setDiscordConnectionMode,
    discordBotToken,
    setDiscordBotToken,
    discordDefaultEnvironmentId,
    setDiscordDefaultEnvironmentId,
    discordAgentId,
    setDiscordAgentId,
    discordTools,
    setDiscordTools,
    discordPrefixEnabled,
    setDiscordPrefixEnabled,
    discordKeywordEnabled,
    setDiscordKeywordEnabled,
    discordLlmFallbackEnabled,
    setDiscordLlmFallbackEnabled,
    discordChannelHistoryEnabled,
    setDiscordChannelHistoryEnabled,
    discordChannelHistoryMaxCharsDraft,
    setDiscordChannelHistoryMaxCharsDraft,
    discordChannelHistoryIncludePinnedMessages,
    setDiscordChannelHistoryIncludePinnedMessages
  };
}
