import type {
  ConnectorBinding,
  EmailConnectorStatusResponse,
  GitHubConnectorStatusResponse,
  SharedConnectorStatus
} from "./workspaceConnectorsTypes";

interface ConnectorReadinessInput {
  activeWorkspaceRole: string | null;
  lastSetupWebhookUrl: string | null;
  telegramConnector: ConnectorBinding | null;
  githubBinding: ConnectorBinding | null;
  githubConnector: GitHubConnectorStatusResponse | null;
  sharedConnectorStatus: SharedConnectorStatus | null;
  emailBinding: ConnectorBinding | null;
  emailConnectorStatus: EmailConnectorStatusResponse | null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function isEmailAdminReady(status: EmailConnectorStatusResponse | null): boolean {
  return (
    status?.enabled === true &&
    status.admin.enabled &&
    status.admin.hasWebhookSecret &&
    status.admin.hasBrevoApiKey &&
    typeof status.admin.inboundDomain === "string" &&
    status.admin.inboundDomain.length > 0
  );
}

/** What each connector tab may show or allow, derived from the loaded connector state. */
export function deriveConnectorReadiness(input: ConnectorReadinessInput) {
  const { emailConnectorStatus, githubConnector, sharedConnectorStatus } = input;
  const isOwner = input.activeWorkspaceRole === "owner";

  return {
    displayedTelegramWebhookUrl: input.lastSetupWebhookUrl ?? nonEmptyString(input.telegramConnector?.webhookUrl),
    displayedGithubWebhookUrl: nonEmptyString(input.githubBinding?.webhookUrl),
    canManageGithub: githubConnector?.canManage ?? isOwner,
    canManageConnectors: sharedConnectorStatus?.canManageConnectors ?? isOwner,
    githubAppConfigured: githubConnector?.app.configured === true,
    githubInstallationConnected: githubConnector?.installation.connected === true,
    sharedTelegramReady:
      sharedConnectorStatus?.telegram.enabled === true && sharedConnectorStatus.telegram.hasToken === true,
    sharedDiscordReady:
      sharedConnectorStatus?.discord.enabled === true && sharedConnectorStatus.discord.hasToken === true,
    emailAdminReady: isEmailAdminReady(emailConnectorStatus),
    emailAddressMode: emailConnectorStatus?.admin.addressMode ?? sharedConnectorStatus?.email.addressMode ?? "random",
    displayedEmailAddress: emailConnectorStatus?.connector.connected
      ? emailConnectorStatus.connector.emailAddress
      : input.emailBinding?.config.emailAddress ?? null
  };
}
