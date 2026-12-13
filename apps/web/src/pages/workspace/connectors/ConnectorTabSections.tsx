import type { FormEventHandler, ReactNode } from "react";
import { AdvancedFlagsCard, DefaultEnvironmentField } from "../../../components/connectors/ConnectorSettingsSections";
import { AgentDropdown } from "../../../components/tasks/AgentDropdown";
import { ToolOptionsDropdown } from "../../../components/tasks/ToolOptionsDropdown";
import type { TaskToolOptions } from "../../../lib/types";
import type { ConnectorPanelSharedProps } from "./workspaceConnectorPanelShared";

const NOTE_CARD_STYLE = { boxShadow: "none", background: "var(--surface-muted)" } as const;

/** What every connector applies to the runs it starts: where they go, which agent, tools and routing. */
export interface ConnectorRunDefaultsValues {
  defaultEnvironmentId: string;
  agentId: string | null;
  tools: TaskToolOptions;
  prefixEnabled: boolean;
  keywordEnabled: boolean;
  llmFallbackEnabled: boolean;
  onDefaultEnvironmentChange: (value: string) => void;
  onAgentChange: (value: string | null) => void;
  onToolsChange: (value: TaskToolOptions) => void;
  onPrefixEnabledChange: (value: boolean) => void;
  onKeywordEnabledChange: (value: boolean) => void;
  onLlmFallbackEnabledChange: (value: boolean) => void;
}

export function ConnectorTabHeader(props: { description: ReactNode; label: string; status: string | null }) {
  return (
    <div className="section-head" style={{ marginBottom: "1rem" }}>
      <p className="muted-text" style={{ margin: 0 }}>{props.description}</p>
      <span className={`badge ${props.status === "active" ? "good" : "muted"}`}>
        {props.status ? `${props.label}: ${props.status}` : `${props.label}: not configured`}
      </span>
    </div>
  );
}

/** A muted card with a title and, below it, either a hint line or custom content. */
export function ConnectorNoteCard(props: { title: string; hint?: ReactNode; children?: ReactNode }) {
  return (
    <div className="section-card" style={NOTE_CARD_STYLE}>
      <strong>{props.title}</strong>
      {props.hint !== undefined ? <p className="hint-text" style={{ margin: "0.35rem 0 0" }}>{props.hint}</p> : null}
      {props.children}
    </div>
  );
}

/** A note card showing an endpoint URL the connector's provider has to call. */
export function ConnectorEndpointCard(props: { title: string; url: string; hint?: string }) {
  return (
    <ConnectorNoteCard title={props.title}>
      <p style={{ margin: "0.35rem 0 0", wordBreak: "break-word" }}>
        <code>{props.url}</code>
      </p>
      {props.hint ? <p className="hint-text" style={{ margin: "0.35rem 0 0" }}>{props.hint}</p> : null}
    </ConnectorNoteCard>
  );
}

function ConnectorAgentField(props: ConnectorPanelSharedProps & ConnectorRunDefaultsValues & { triggerLabel: string }) {
  if (props.availableAgents.length === 0) {
    return null;
  }
  return (
    <label>
      <strong>Agent</strong>
      <AgentDropdown
        availableAgents={props.availableAgents}
        selectedAgentId={props.agentId}
        defaultAgentId={props.defaultAgentId}
        onChange={props.onAgentChange}
        disabled={!props.canManageConnectors}
        variant="button"
        allowNoSelection
      />
      <span className="hint-text">
        Leave this unset to use the default agent. When selected, every {props.triggerLabel}-triggered run uses that agent preset.
      </span>
    </label>
  );
}

/**
 * The run defaults every connector form shows: default project, agent, tools and routing flags.
 * `triggerLabel` names the connector in hints, as in "every Telegram-triggered run".
 */
export function ConnectorRunDefaults(
  props: ConnectorPanelSharedProps & ConnectorRunDefaultsValues & { triggerLabel: string; environmentHint: string }
) {
  const disabled = !props.canManageConnectors;
  return (
    <>
      <DefaultEnvironmentField
        value={props.defaultEnvironmentId}
        environments={props.activeEnvironments}
        onChange={props.onDefaultEnvironmentChange}
        hint={props.environmentHint}
        disabled={disabled}
      />
      <ConnectorAgentField {...props} />
      <label>
        <strong>Tools selection</strong>
        <ToolOptionsDropdown
          toolOptions={props.tools}
          onChange={props.onToolsChange}
          availableSkills={props.availableSkills}
          showMemorySearch={props.workspaceMemoryEnabled}
          disabled={disabled}
          variant="button"
          label="Tools selection"
        />
        <span className="hint-text">These defaults are applied to every {props.triggerLabel}-triggered run for this workspace.</span>
      </label>
      <AdvancedFlagsCard
        prefixEnabled={props.prefixEnabled}
        keywordEnabled={props.keywordEnabled}
        llmFallbackEnabled={props.llmFallbackEnabled}
        onPrefixEnabledChange={props.onPrefixEnabledChange}
        onKeywordEnabledChange={props.onKeywordEnabledChange}
        onLlmFallbackEnabledChange={props.onLlmFallbackEnabledChange}
        disabled={disabled}
      />
    </>
  );
}

export function ConnectorFormErrors(props: { loadError: string | null; saveError: string | null }) {
  return (
    <>
      {props.loadError && <p className="error-text">{props.loadError}</p>}
      {props.saveError && <p className="error-text">{props.saveError}</p>}
    </>
  );
}

/** The save button, any extra actions, then Refresh. */
export function ConnectorSaveActions(props: {
  isSaving: boolean;
  submitDisabled: boolean;
  submitLabel: string;
  extraActions?: ReactNode;
  onRefresh: () => void;
}) {
  return (
    <div className="row-actions">
      <button className="btn primary" type="submit" disabled={props.submitDisabled}>
        {props.isSaving ? "Saving..." : props.submitLabel}
      </button>
      {props.extraActions}
      <button className="btn ghost" type="button" disabled={props.isSaving} onClick={props.onRefresh}>
        Refresh
      </button>
    </div>
  );
}

/** A connector set up in one form: header, the form's fields, errors, then the save row. */
export function ConnectorTabShell(props: {
  label: string;
  description: ReactNode;
  status: string | null;
  onSubmit: FormEventHandler<HTMLFormElement>;
  loadError: string | null;
  saveError: string | null;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <form className="stack-form" onSubmit={props.onSubmit} style={{ marginTop: "1rem" }}>
      <ConnectorTabHeader description={props.description} label={props.label} status={props.status} />
      {props.children}
      <ConnectorFormErrors loadError={props.loadError} saveError={props.saveError} />
      {props.actions}
    </form>
  );
}
