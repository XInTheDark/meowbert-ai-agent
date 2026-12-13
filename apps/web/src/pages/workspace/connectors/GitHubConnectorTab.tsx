import type { FormEventHandler } from "react";
import { PairingCard, type PairCodeState } from "../../../components/connectors/ConnectorSettingsSections";
import type { ConnectorBinding, GitHubConnectorStatusResponse } from "./workspaceConnectorsTypes";
import type { ConnectorPanelSharedProps } from "./workspaceConnectorPanelShared";
import {
  ConnectorEndpointCard,
  ConnectorFormErrors,
  ConnectorNoteCard,
  ConnectorRunDefaults,
  ConnectorSaveActions,
  ConnectorTabHeader,
  type ConnectorRunDefaultsValues
} from "./ConnectorTabSections";

interface GitHubConnectorTabProps extends ConnectorPanelSharedProps, ConnectorRunDefaultsValues {
  binding: ConnectorBinding | null;
  status: GitHubConnectorStatusResponse | null;
  pairCode: PairCodeState | null;
  canManageGithub: boolean;
  githubAppConfigured: boolean;
  githubInstallationConnected: boolean;
  displayedGithubWebhookUrl: string | null;
  githubDefaultOrgDraft: string;
  githubAppConfigJsonDraft: string;
  onIssueCode: () => void;
  onAppConfigSubmit: FormEventHandler<HTMLFormElement>;
  onConnectorSubmit: FormEventHandler<HTMLFormElement>;
  onDefaultOrgSubmit: FormEventHandler<HTMLFormElement>;
  onConnectInstall: () => void;
  onConnectExistingInstall: () => void;
  onDisconnect: () => void;
  onDefaultOrgChange: (value: string) => void;
  onAppConfigJsonChange: (value: string) => void;
}

function GitHubAppConfigForm(props: GitHubConnectorTabProps) {
  return (
    <form className="stack-form" onSubmit={props.onAppConfigSubmit}>
      <div className="info-panel">
        <strong>GitHub App setup checklist</strong>
        <ol className="hint-text" style={{ margin: "0.45rem 0 0", paddingLeft: "1.2rem" }}>
          <li>Create a GitHub App in Developer Settings.</li>
          <li>Set Webhook URL to <code>{props.status?.setup.webhookUrl ?? ""}</code>.</li>
          <li>Set Setup URL to <code>{props.status?.setup.callbackUrl ?? ""}</code>.</li>
          <li>
            Subscribe to events:{" "}
            {props.status?.setup.requiredEvents?.map((eventName, index) =>
              index === 0 ? <code key={eventName}>{eventName}</code> : <span key={eventName}>, <code>{eventName}</code></span>
            )}
            .
          </li>
          <li>
            Grant repository permissions: <code>Issues</code> read/write, <code>Pull requests</code> read/write,
            and <code>Contents</code> read/write for private repo clone and push.
          </li>
          <li>Generate a private key in GitHub and paste credentials JSON below.</li>
        </ol>
      </div>

      <label>
        <strong>GitHub App config JSON</strong>
        <textarea
          value={props.githubAppConfigJsonDraft}
          onChange={(event) => props.onAppConfigJsonChange(event.target.value)}
          rows={12}
          style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}
          disabled={!props.canManageGithub || props.isSaving}
        />
        <span className="hint-text">
          Required keys: <code>appId</code>, <code>appSlug</code>, <code>privateKeyPem</code>, <code>webhookSecret</code>.
        </span>
        <span className="hint-text" style={{ display: "block", marginTop: "0.35rem" }}>
          <strong>appId</strong>: numeric GitHub App ID. <strong>appSlug</strong>: the app slug from{" "}
          <code>https://github.com/apps/&lt;slug&gt;</code> (and the mention handle <code>@slug</code>).
        </span>
        <span className="hint-text" style={{ display: "block", marginTop: "0.25rem" }}>
          <strong>privateKeyPem</strong>: keep the PEM as one JSON string and escape line breaks as{" "}
          <code>\\n</code>. <strong>webhookSecret</strong>: secret from GitHub App webhook settings.
        </span>
        <span className="hint-text" style={{ display: "block", marginTop: "0.25rem" }}>
          <strong>clientId</strong>/<strong>clientSecret</strong> are optional for this connector flow.
          You can leave both as <code>null</code>.
        </span>
      </label>

      <div className="row-actions">
        <button className="btn primary" type="submit" disabled={!props.canManageGithub || props.isSaving}>
          {props.isSaving ? "Saving..." : "Save GitHub App Config"}
        </button>
        <button
          className="btn ghost"
          type="button"
          disabled={props.isSaving || !props.canManageGithub || !props.githubAppConfigured}
          onClick={props.onConnectInstall}
        >
          {props.githubInstallationConnected ? "Reinstall / Change Repos" : "Connect & Install App"}
        </button>
        <button
          className="btn ghost"
          type="button"
          disabled={props.isSaving || !props.canManageGithub || !props.githubAppConfigured}
          onClick={props.onConnectExistingInstall}
        >
          Use Existing Installation
        </button>
      </div>
    </form>
  );
}

function GitHubInstallationStatus(props: GitHubConnectorTabProps) {
  return (
    <ConnectorNoteCard
      title="Installation status"
      hint={props.githubInstallationConnected
        ? `Connected installation #${props.status?.installation.connected ? props.status.installation.installationId : ""}`
        : "No GitHub App installation connected yet."}
    >
      {props.status?.installation.connected ? (
        <div style={{ display: "grid", gap: "0.35rem", marginTop: "0.45rem" }}>
          <p style={{ margin: 0 }}>
            <strong>Account</strong>: {props.status.installation.accountLogin ?? "(unknown)"}
          </p>
          <p style={{ margin: 0 }}>
            <strong>Type</strong>: {props.status.installation.accountType ?? "(unknown)"}
          </p>
          <p style={{ margin: 0 }}>
            <strong>Connected at</strong>: {props.status.installation.connectedAt ?? "(unknown)"}
          </p>
          <p style={{ margin: 0 }}>
            <strong>Repo access</strong>: {props.status.installation.access?.repositorySelection ?? "unknown"}
          </p>
          <p style={{ margin: 0 }}>
            <strong>Contents</strong>: {props.status.installation.access?.contentsPermission ?? "not granted"}
          </p>
          {props.status.installation.access?.ok === false ? (
            <p className="hint-text" style={{ margin: 0, color: "var(--danger)" }}>
              Could not verify GitHub App permissions: {props.status.installation.access.error ?? "unknown error"}
            </p>
          ) : props.status.installation.access && !props.status.installation.access.canWriteContents ? (
            <p className="hint-text" style={{ margin: 0, color: "var(--danger)" }}>
              Private repo clone/push needs GitHub App Contents read/write permission. Update the App permissions,
              then reinstall or accept the permission update in GitHub.
            </p>
          ) : null}
        </div>
      ) : null}
    </ConnectorNoteCard>
  );
}

function GitHubDefaultOrgForm(props: GitHubConnectorTabProps) {
  return (
    <form className="stack-form" onSubmit={props.onDefaultOrgSubmit}>
      <label>
        <strong>Default GitHub organization</strong>
        <input
          value={props.githubDefaultOrgDraft}
          onChange={(event) => props.onDefaultOrgChange(event.target.value)}
          placeholder="my-org"
          disabled={!props.githubAppConfigured || !props.canManageGithub || props.isSaving}
        />
        <span className="hint-text">
          Used as the default org hint for tasks that create repos unless the prompt specifies another target.
        </span>
      </label>

      <div className="row-actions">
        <button className="btn primary" type="submit" disabled={!props.githubAppConfigured || !props.canManageGithub || props.isSaving}>
          {props.isSaving ? "Saving..." : "Save GitHub Defaults"}
        </button>
        <button
          className="btn ghost danger-outline"
          type="button"
          disabled={!props.githubAppConfigured || !props.canManageGithub || props.isSaving}
          onClick={props.onDisconnect}
        >
          Disconnect GitHub
        </button>
      </div>
    </form>
  );
}

export function GitHubConnectorTab(props: GitHubConnectorTabProps) {
  const { binding, isSaving } = props;

  return (
    <div className="stack-form" style={{ marginTop: "1rem" }}>
      <ConnectorTabHeader
        label="GitHub"
        status={binding?.status ?? null}
        description={(
          <>
            Configure a workspace GitHub App, install it on target repositories, then mention the app bot in
            issue/PR comments to create tasks. Only paired GitHub users can trigger runs.
          </>
        )}
      />

      <PairingCard
        connectorLabel="GitHub"
        pairing={binding?.pairing}
        pairCode={props.pairCode}
        isSaving={isSaving}
        isConnectorActive={binding?.status === "active"}
        onIssueCode={props.onIssueCode}
      />

      <GitHubAppConfigForm {...props} />

      <form className="stack-form" onSubmit={props.onConnectorSubmit}>
        <GitHubInstallationStatus {...props} />

        <ConnectorRunDefaults
          {...props}
          triggerLabel="GitHub"
          environmentHint="Used as the fallback destination for GitHub mention-triggered tasks."
        />

        {props.displayedGithubWebhookUrl ? (
          <ConnectorEndpointCard title="GitHub webhook URL" url={props.displayedGithubWebhookUrl} />
        ) : null}

        <ConnectorSaveActions
          isSaving={isSaving}
          submitDisabled={isSaving || props.isLoading || props.activeEnvironments.length === 0 || !props.canManageConnectors || !props.githubInstallationConnected}
          submitLabel={binding ? "Update GitHub Connector" : "Enable GitHub Connector"}
          onRefresh={props.onRefresh}
        />
      </form>

      <GitHubDefaultOrgForm {...props} />

      <ConnectorFormErrors loadError={props.loadError} saveError={props.saveError} />
    </div>
  );
}
