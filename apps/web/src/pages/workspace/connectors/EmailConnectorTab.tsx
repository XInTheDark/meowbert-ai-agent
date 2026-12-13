import type { FormEventHandler } from "react";
import type { ConnectorBinding, EmailConnectorStatusResponse } from "./workspaceConnectorsTypes";
import type { ConnectorPanelSharedProps } from "./workspaceConnectorPanelShared";
import {
  ConnectorRunDefaults,
  ConnectorSaveActions,
  ConnectorTabShell,
  type ConnectorRunDefaultsValues
} from "./ConnectorTabSections";

interface EmailConnectorTabProps extends ConnectorPanelSharedProps, ConnectorRunDefaultsValues {
  connector: ConnectorBinding | null;
  status: EmailConnectorStatusResponse | null;
  displayedEmailAddress: string | null;
  emailAdminReady: boolean;
  emailAddressMode: "random" | "workspace_custom";
  emailLocalPartDraft: string;
  senderPolicy: "allow_any" | "trusted_only";
  trustedAddressesDraft: string;
  onSubmit: FormEventHandler<HTMLFormElement>;
  onDisconnect: () => void;
  onLocalPartChange: (value: string) => void;
  onSenderPolicyChange: (value: "allow_any" | "trusted_only") => void;
  onTrustedAddressesChange: (value: string) => void;
}

function EmailAddressFields(props: EmailConnectorTabProps) {
  const { canManageConnectors, emailAddressMode, senderPolicy } = props;
  return (
    <>
      <div className="info-panel">
        <strong>Inbound status</strong>
        <p className="hint-text" style={{ margin: "0.35rem 0 0" }}>
          {props.emailAdminReady
            ? `Inbound domain is ${props.status?.admin.inboundDomain}. Webhook and Brevo API credentials are ready.`
            : "Platform admin still needs to enable/configure Email Inbound in Admin → Connectors."}
        </p>
        {props.displayedEmailAddress ? (
          <p style={{ margin: "0.45rem 0 0", wordBreak: "break-all" }}>
            Workspace address: <code>{props.displayedEmailAddress}</code>
          </p>
        ) : null}
      </div>

      <label>
        <strong>Address mode</strong>
        <input value={emailAddressMode === "workspace_custom" ? "Workspace custom local-part" : "Random local-part (admin managed)"} disabled />
      </label>

      <label>
        <strong>Local-part</strong>
        <input
          value={props.emailLocalPartDraft}
          onChange={(event) => props.onLocalPartChange(event.target.value)}
          placeholder={emailAddressMode === "workspace_custom" ? "team-inbox" : "auto-generated"}
          disabled={!canManageConnectors || emailAddressMode !== "workspace_custom"}
        />
        <span className="hint-text">
          {emailAddressMode === "workspace_custom"
            ? "Workspace owners can choose this local-part."
            : "Admin policy is set to random mode; local-part is generated and locked."}
        </span>
      </label>

      <label>
        <strong>Sender policy</strong>
        <select
          value={senderPolicy}
          onChange={(event) => props.onSenderPolicyChange(event.target.value as "allow_any" | "trusted_only")}
          disabled={!canManageConnectors}
        >
          <option value="allow_any">Allow any incoming sender (risky)</option>
          <option value="trusted_only">Only allow trusted addresses</option>
        </select>
      </label>

      {senderPolicy === "trusted_only" ? (
        <label>
          <strong>Trusted addresses (comma-separated)</strong>
          <input
            value={props.trustedAddressesDraft}
            onChange={(event) => props.onTrustedAddressesChange(event.target.value)}
            placeholder="alice@example.com, buildbot@example.com"
            disabled={!canManageConnectors}
          />
          <span className="hint-text">Untrusted senders are ignored without response.</span>
        </label>
      ) : null}
    </>
  );
}

export function EmailConnectorTab(props: EmailConnectorTabProps) {
  const { canManageConnectors, connector, isSaving } = props;

  return (
    <ConnectorTabShell
      label="Email"
      description="Assign a workspace email address. Inbound emails route into tasks and responses are sent back by email."
      status={connector?.status ?? null}
      onSubmit={props.onSubmit}
      loadError={props.loadError}
      saveError={props.saveError}
      actions={(
        <ConnectorSaveActions
          isSaving={isSaving}
          submitDisabled={isSaving || props.isLoading || props.activeEnvironments.length === 0 || !canManageConnectors || !props.emailAdminReady}
          submitLabel={connector ? "Update Email Setup" : "Connect Email"}
          extraActions={connector ? (
            <button className="btn ghost" type="button" disabled={isSaving || !canManageConnectors} onClick={props.onDisconnect}>
              Disconnect
            </button>
          ) : null}
          onRefresh={props.onRefresh}
        />
      )}
    >
      <EmailAddressFields {...props} />

      <ConnectorRunDefaults
        {...props}
        triggerLabel="email"
        environmentHint="Used as the safe fallback destination for email-created tasks."
      />

      {!canManageConnectors ? (
        <p className="hint-text" style={{ margin: 0 }}>
          Only workspace owners can change email connector setup.
        </p>
      ) : null}
    </ConnectorTabShell>
  );
}
