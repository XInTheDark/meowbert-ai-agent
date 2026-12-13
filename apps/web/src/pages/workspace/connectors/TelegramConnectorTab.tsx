import type { FormEventHandler } from "react";
import { PairingCard, type PairCodeState } from "../../../components/connectors/ConnectorSettingsSections";
import type { ConnectorBinding } from "./workspaceConnectorsTypes";
import type { ConnectorPanelSharedProps } from "./workspaceConnectorPanelShared";
import {
  ConnectorEndpointCard,
  ConnectorNoteCard,
  ConnectorRunDefaults,
  ConnectorSaveActions,
  ConnectorTabShell,
  type ConnectorRunDefaultsValues
} from "./ConnectorTabSections";

interface TelegramConnectorTabProps extends ConnectorPanelSharedProps, ConnectorRunDefaultsValues {
  connector: ConnectorBinding | null;
  pairCode: PairCodeState | null;
  sharedTelegramReady: boolean;
  displayedTelegramWebhookUrl: string | null;
  connectionMode: "custom" | "shared";
  mode: "webhook" | "polling";
  botToken: string;
  onIssueCode: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onConnectionModeChange: (value: "custom" | "shared") => void;
  onModeChange: (value: "webhook" | "polling") => void;
  onBotTokenChange: (value: string) => void;
}

function TelegramCustomBotFields(props: TelegramConnectorTabProps) {
  const disabled = !props.canManageConnectors;
  return (
    <>
      <label>
        <strong>Mode</strong>
        <select
          value={props.mode}
          onChange={(event) => props.onModeChange(event.target.value as "webhook" | "polling")}
          disabled={disabled}
        >
          <option value="webhook">Webhook (recommended for production)</option>
          <option value="polling">Polling (recommended for local development)</option>
        </select>
        <span className="hint-text">
          Webhook mode needs a public HTTPS API URL. Polling mode fetches updates directly from Telegram.
        </span>
      </label>

      <label>
        <strong>Telegram bot token</strong>
        <input
          type="password"
          value={props.botToken}
          onChange={(event) => props.onBotTokenChange(event.target.value)}
          placeholder="123456789:AA..."
          autoComplete="off"
          disabled={disabled}
        />
        <span className="hint-text">Create a bot in @BotFather, then paste the token here.</span>
      </label>
    </>
  );
}

export function TelegramConnectorTab(props: TelegramConnectorTabProps) {
  const { canManageConnectors, connectionMode, connector, isSaving } = props;

  return (
    <ConnectorTabShell
      label="Telegram"
      description="Connect Telegram once per workspace. Only paired Telegram accounts can create tasks."
      status={connector?.status ?? null}
      onSubmit={props.onSubmit}
      loadError={props.loadError}
      saveError={props.saveError}
      actions={(
        <ConnectorSaveActions
          isSaving={isSaving}
          submitDisabled={isSaving || props.isLoading || props.activeEnvironments.length === 0 || !canManageConnectors}
          submitLabel={connector ? "Update Telegram Setup" : "Connect Telegram"}
          onRefresh={props.onRefresh}
        />
      )}
    >
      <PairingCard
        connectorLabel="Telegram"
        pairing={connector?.pairing}
        pairCode={props.pairCode}
        isSaving={isSaving}
        isConnectorActive={connector?.status === "active"}
        onIssueCode={props.onIssueCode}
      />

      <label>
        <strong>Connection mode</strong>
        <select
          value={connectionMode}
          onChange={(event) => props.onConnectionModeChange(event.target.value as "custom" | "shared")}
          disabled={!canManageConnectors}
        >
          <option value="custom">Custom bot token</option>
          <option value="shared">Shared bot (platform-managed)</option>
        </select>
      </label>

      {connectionMode === "custom" ? (
        <TelegramCustomBotFields {...props} />
      ) : (
        <ConnectorNoteCard
          title="Shared Telegram bot"
          hint={props.sharedTelegramReady
            ? "Shared Telegram bot is available. Save to attach this workspace to it."
            : "Platform admin has not enabled a shared Telegram bot yet."}
        />
      )}

      <ConnectorRunDefaults
        {...props}
        triggerLabel="Telegram"
        environmentHint="Used as the safe fallback destination for Telegram tasks."
      />

      {!canManageConnectors ? (
        <p className="hint-text" style={{ margin: 0 }}>
          Only workspace owners can change connector setup. You can still pair your own account below.
        </p>
      ) : null}

      {props.displayedTelegramWebhookUrl ? (
        <ConnectorEndpointCard
          title="Webhook endpoint"
          url={props.displayedTelegramWebhookUrl}
          hint="Setup now registers this automatically when webhook mode is selected."
        />
      ) : null}

      {connectionMode === "custom" && props.mode === "polling" ? (
        <ConnectorNoteCard
          title="Polling mode"
          hint="The API service will poll Telegram every few seconds and create tasks from new messages."
        />
      ) : null}

      {connectionMode === "shared" ? (
        <ConnectorNoteCard
          title="Shared bot commands"
          hint={<>In DM, use /workspace list and /workspace use &lt;slug&gt; to choose routing context.</>}
        />
      ) : null}
    </ConnectorTabShell>
  );
}
