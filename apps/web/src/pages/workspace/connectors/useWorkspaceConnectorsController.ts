import { useSearchParams } from "react-router-dom";
import { deriveConnectorReadiness } from "./connectorReadiness";
import { useConnectorDefaultEnvironmentSelection } from "./useConnectorDefaultEnvironmentSelection";
import { useConnectorsPageState } from "./useConnectorsPageState";
import { useConnectorsWorkspaceContext } from "./useConnectorsWorkspaceContext";
import { useConnectorTabParam } from "./useConnectorTabParam";
import { useDiscordConnectorState } from "./useDiscordConnectorState";
import { useEmailConnectorState } from "./useEmailConnectorState";
import { useGitHubConnectorState } from "./useGitHubConnectorState";
import { useTelegramConnectorState } from "./useTelegramConnectorState";
import { useWorkspaceConnectorCatalog } from "./useWorkspaceConnectorCatalog";
import { useWorkspaceConnectorsActions } from "./useWorkspaceConnectorsActions";
import { useWorkspaceConnectorsLoading } from "./useWorkspaceConnectorsLoading";
import { useWorkspaceSources } from "./useWorkspaceSources";

export function useWorkspaceConnectorsController() {
  const workspace = useConnectorsWorkspaceContext();
  const { api, activeWorkspaceId, activeEnvironments, capabilities, defaultToolOptions, platform, setFlash } = workspace;
  const [searchParams, setSearchParams] = useSearchParams();
  const { availableAgents, availableSkills, defaultAgentId } = useWorkspaceConnectorCatalog(api, activeWorkspaceId);
  const page = useConnectorsPageState();
  const telegram = useTelegramConnectorState(defaultToolOptions);
  const discord = useDiscordConnectorState(defaultToolOptions);
  const email = useEmailConnectorState(defaultToolOptions);
  const github = useGitHubConnectorState(defaultToolOptions);
  const { activeTab, setActiveTab } = useConnectorTabParam(searchParams, setSearchParams);

  const { loadConnectors } = useWorkspaceConnectorsLoading({
    api,
    activeWorkspaceId,
    defaultToolOptions,
    workspaceMemoryEnabled: workspace.workspaceMemoryEnabled,
    searchParams,
    setSearchParams,
    setFlash,
    ...page,
    ...telegram,
    ...discord,
    ...email,
    ...github
  });

  useConnectorDefaultEnvironmentSelection(activeEnvironments, telegram.telegramDefaultEnvironmentId, telegram.setTelegramDefaultEnvironmentId);
  useConnectorDefaultEnvironmentSelection(activeEnvironments, discord.discordDefaultEnvironmentId, discord.setDiscordDefaultEnvironmentId);
  useConnectorDefaultEnvironmentSelection(activeEnvironments, email.emailDefaultEnvironmentId, email.setEmailDefaultEnvironmentId);
  useConnectorDefaultEnvironmentSelection(activeEnvironments, github.githubDefaultEnvironmentId, github.setGithubDefaultEnvironmentId);

  const readiness = deriveConnectorReadiness({
    activeWorkspaceRole: workspace.activeWorkspaceRole,
    lastSetupWebhookUrl: telegram.lastSetupWebhookUrl,
    telegramConnector: telegram.telegramConnector,
    githubBinding: github.githubBinding,
    githubConnector: github.githubConnector,
    sharedConnectorStatus: page.sharedConnectorStatus,
    emailBinding: email.emailBinding,
    emailConnectorStatus: email.emailConnectorStatus
  });

  const actions = useWorkspaceConnectorsActions({
    api,
    activeWorkspaceId,
    capabilities,
    platform,
    setFlash,
    loadConnectors,
    ...page,
    ...telegram,
    ...discord,
    ...email,
    ...github,
    ...readiness
  });

  const sources = useWorkspaceSources({ api, activeWorkspaceId, capabilities, platform, searchParams, setSearchParams, setFlash });

  return {
    activeEnvironments,
    availableAgents,
    availableSkills,
    defaultAgentId,
    workspaceMemoryEnabled: workspace.workspaceMemoryEnabled,
    ...page,
    ...telegram,
    ...discord,
    ...email,
    ...github,
    ...readiness,
    activeTab,
    setActiveTab,
    sources: sources.sources,
    sourcesCanManage: sources.canManage,
    sourcesLoading: sources.isLoading,
    sourcesSaving: sources.isSaving,
    sourcesError: sources.error,
    loadConnectors,
    loadSources: sources.loadSources,
    handleSourceConnect: sources.handleConnect,
    handleSourceDisconnect: sources.handleDisconnect,
    handleSourceConfigureRclone: sources.handleConfigureRclone,
    ...actions
  };
}
