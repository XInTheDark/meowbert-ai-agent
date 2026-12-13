import type { FormEventHandler } from "react";
import { PairingCard, type PairCodeState } from "../../../components/connectors/ConnectorSettingsSections";
import type { ConnectorBinding } from "./workspaceConnectorsTypes";
import type { ConnectorPanelSharedProps } from "./workspaceConnectorPanelShared";
import {
  ConnectorNoteCard,
  ConnectorRunDefaults,
  ConnectorSaveActions,
  ConnectorTabShell,
  type ConnectorRunDefaultsValues
} from "./ConnectorTabSections";

interface DiscordConnectorTabProps extends ConnectorPanelSharedProps, ConnectorRunDefaultsValues {
  connector: ConnectorBinding | null;
  pairCode: PairCodeState | null;
  sharedDiscordReady: boolean;
  connectionMode: "custom" | "shared";
  botToken: string;
  channelHistoryEnabled: boolean;
  channelHistoryMaxCharsDraft: string;
  channelHistoryIncludePinnedMessages: boolean;
  onIssueCode: () => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onConnectionModeChange: (value: "custom" | "shared") => void;
  onBotTokenChange: (value: string) => void;
  onChannelHistoryEnabledChange: (value: boolean) => void;
  onChannelHistoryMaxCharsDraftChange: (value: string) => void;
  onChannelHistoryIncludePinnedMessagesChange: (value: boolean) => void;
}

function DiscordChannelHistoryCard(props: DiscordConnectorTabProps) {
  const disabled = !props.canManageConnectors;
  return (
    <div className="section-card" style={{ gap: "0.45rem", boxShadow: "none", background: "var(--surface-muted)" }}>
      <strong>Channel history context</strong>
      <p className="hint-text" style={{ margin: 0 }}>
        Optionally include recent channel messages as context for each Discord task message.
      </p>
      <label style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
        <input
          type="checkbox"
          checked={props.channelHistoryEnabled}
          onChange={(event) => props.onChannelHistoryEnabledChange(event.target.checked)}
          disabled={disabled}
          style={{ width: "1rem", height: "1rem" }}
        />
        <span>Include current channel history</span>
      </label>
      <label>
        <strong>History max chars (optional override)</strong>
        <input
          type="number"
          min={1}
          step={1}
          disabled={!props.channelHistoryEnabled || disabled}
          value={props.channelHistoryMaxCharsDraft}
          onChange={(event) => props.onChannelHistoryMaxCharsDraftChange(event.target.value)}
          placeholder="Uses ~20% of project max context window when blank"
        />
      </label>
      <label style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
        <input
          type="checkbox"
          checked={props.channelHistoryIncludePinnedMessages}
          disabled={!props.channelHistoryEnabled || disabled}
          onChange={(event) => props.onChannelHistoryIncludePinnedMessagesChange(event.target.checked)}
          style={{ width: "1rem", height: "1rem" }}
        />
        <span>Prioritize pinned messages (and linked assistant replies)</span>
      </label>
    </div>
  );
}

export function DiscordConnectorTab(props: DiscordConnectorTabProps) {
  const { canManageConnectors, connectionMode, connector, isSaving } = props;

  return (
    <ConnectorTabShell
      label="Discord"
      description="Connect a Discord bot via gateway. Only paired users are allowed, and guild messages must mention the bot."
      status={connector?.status ?? null}
      onSubmit={props.onSubmit}
      loadError={props.loadError}
      saveError={props.saveError}
      actions={(
        <ConnectorSaveActions
          isSaving={isSaving}
          submitDisabled={isSaving || props.isLoading || props.activeEnvironments.length === 0 || !canManageConnectors}
          submitLabel={connector ? "Update Discord Setup" : "Connect Discord"}
          onRefresh={props.onRefresh}
        />
      )}
    >
      <PairingCard
        connectorLabel="Discord"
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
        <label>
          <strong>Discord bot token</strong>
          <input
            type="password"
            value={props.botToken}
            onChange={(event) => props.onBotTokenChange(event.target.value)}
            placeholder="MTA..."
            autoComplete="off"
            disabled={!canManageConnectors}
          />
          <span className="hint-text">Create a bot in Discord Developer Portal and paste the token here.</span>
        </label>
      ) : (
        <ConnectorNoteCard
          title="Shared Discord bot"
          hint={props.sharedDiscordReady
            ? "Shared Discord bot is available. Save to attach this workspace to it."
            : "Platform admin has not enabled a shared Discord bot yet."}
        />
      )}

      <ConnectorRunDefaults
        {...props}
        triggerLabel="Discord"
        environmentHint="Used as the safe fallback destination for Discord tasks."
      />

      <DiscordChannelHistoryCard {...props} />

      {!canManageConnectors ? (
        <p className="hint-text" style={{ margin: 0 }}>
          Only workspace owners can change connector setup. You can still pair your own account below.
        </p>
      ) : null}

      <ConnectorNoteCard
        title="Gateway mode"
        hint="Discord messages stream in real time. Paired users can message in DMs, or mention the bot in server channels."
      />

      {connectionMode === "shared" ? (
        <ConnectorNoteCard
          title="Shared bot commands"
          hint={<>Use @Meowbert /workspace list, /workspace use &lt;slug&gt;, /open, /close, /pair @user, /unpair @user.</>}
        />
      ) : null}
    </ConnectorTabShell>
  );
}
