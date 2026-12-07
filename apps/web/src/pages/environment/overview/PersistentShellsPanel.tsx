import { ChevronDown, Folder, RotateCw, Square, Terminal } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { PersistentShellSessionSummary } from "../../../lib/types";
import { formatDateTime, formatRelative } from "../../../lib/utils";

interface PersistentShellsPanelProps {
  title: string;
  description?: string;
  items: PersistentShellSessionSummary[];
  isLoading: boolean;
  error: string | null;
  onRefresh: () => void;
  onTerminate: (sessionId: string) => Promise<void>;
  onTerminateAll: () => Promise<void>;
  emptyMessage: string;
  actions?: ReactNode;
}

const UUID_SEGMENT_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isActiveShellStatus(status: PersistentShellSessionSummary["status"]): boolean {
  return status === "starting" || status === "running" || status === "idle";
}

function formatWorkingDir(workingDir: string): string {
  const trimmed = workingDir.trim();
  if (!trimmed) return "";
  const parts = trimmed.split("/").filter(Boolean);
  let lastUuidIndex = -1;
  for (let i = 0; i < parts.length; i += 1) {
    if (UUID_SEGMENT_RE.test(parts[i])) lastUuidIndex = i;
  }
  if (lastUuidIndex >= 0) {
    const tail = parts.slice(lastUuidIndex + 1);
    return tail.length > 0 ? `…/${tail.join("/")}` : "…/task-scratch";
  }
  if (parts.length > 4) {
    return `…/${parts.slice(-3).join("/")}`;
  }
  return trimmed;
}

function ShellOutput({ output }: { output: string | null }) {
  if (!output) {
    return <div className="persistent-shell-output-empty">Waiting for output…</div>;
  }

  return <pre className="persistent-shell-output">{output}</pre>;
}

function ShellCommand({ command }: { command: string }) {
  const displayCommand = command || "Idle shell";
  return (
    <details className="persistent-shell-command-details">
      <summary className="persistent-shell-command" title="Expand command">
        <Terminal size={14} aria-hidden="true" className="persistent-shell-command-icon" />
        <code>{displayCommand}</code>
        <ChevronDown size={14} aria-hidden="true" className="persistent-shell-command-chevron" />
      </summary>
      <pre className="persistent-shell-command-expanded">{displayCommand}</pre>
    </details>
  );
}

function ShellCard(props: {
  shell: PersistentShellSessionSummary;
  disabled: boolean;
  onTerminate: (sessionId: string) => void;
}) {
  const { shell } = props;
  const active = isActiveShellStatus(shell.status);
  const shortDir = formatWorkingDir(shell.workingDir);
  return (
    <article className="persistent-shell-card">
      <div className="persistent-shell-card-header">
        <ShellCommand command={shell.command} />
        <div className="persistent-shell-card-status-actions">
          <span className={`persistent-shell-status persistent-shell-status-${shell.status}`}>
            <span className="persistent-shell-status-dot" aria-hidden="true" />
            {shell.status}
          </span>
          {active ? (
            <button
              type="button"
              className="btn ghost icon-btn persistent-shell-terminate-btn"
              onClick={() => props.onTerminate(shell.id)}
              disabled={props.disabled}
              title="Terminate shell"
              aria-label={`Terminate shell ${shell.command}`}
            >
              <Square size={13} />
            </button>
          ) : null}
        </div>
      </div>
      <div className="persistent-shell-meta">
        {shortDir ? (
          <span className="persistent-shell-meta-dir" title={shell.workingDir}>
            <Folder size={12} aria-hidden="true" />
            <span>{shortDir}</span>
          </span>
        ) : null}
        <span title={shell.startedAt ? formatDateTime(shell.startedAt) : undefined}>
          Started {shell.startedAt ? formatRelative(shell.startedAt) : "starting"}
        </span>
        <span title={formatDateTime(shell.updatedAt)}>
          Updated {formatRelative(shell.updatedAt)}
        </span>
        {shell.expiresAt ? (
          <span title={formatDateTime(shell.expiresAt)}>
            Expires {formatDateTime(shell.expiresAt)}
          </span>
        ) : null}
      </div>
      <ShellOutput output={shell.output} />
    </article>
  );
}

export function PersistentShellsPanel(props: PersistentShellsPanelProps) {
  const [terminatingSessionId, setTerminatingSessionId] = useState<string | null>(null);
  const [isTerminatingAll, setIsTerminatingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const hasActiveShells = props.items.some((shell) => isActiveShellStatus(shell.status));
  const isBusy = props.isLoading || isTerminatingAll || terminatingSessionId !== null;

  async function handleTerminate(sessionId: string): Promise<void> {
    setTerminatingSessionId(sessionId);
    setActionError(null);
    try {
      await props.onTerminate(sessionId);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setTerminatingSessionId(null);
    }
  }

  async function handleTerminateAll(): Promise<void> {
    if (!window.confirm("Terminate all active shell sessions?")) return;
    setIsTerminatingAll(true);
    setActionError(null);
    try {
      await props.onTerminateAll();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsTerminatingAll(false);
    }
  }

  return (
    <article className="workbench-panel padded task-command-panel persistent-shells-panel">
      <div className="project-command-header">
        <div className="project-command-title">
          <h2>{props.title}</h2>
          {props.items.length > 0 ? <span className="persistent-shells-count">{props.items.length}</span> : null}
          {props.description ? <p className="muted-text persistent-shells-description">{props.description}</p> : null}
        </div>
        <div className="workbench-actions">
          <button
            type="button"
            className="btn ghost icon-btn"
            onClick={props.onRefresh}
            disabled={props.isLoading}
            title="Refresh shell output"
            aria-label="Refresh shell output"
          >
            <RotateCw size={15} />
          </button>
          {hasActiveShells ? (
            <button
              type="button"
              className="btn ghost persistent-shells-terminate-all-btn"
              onClick={() => void handleTerminateAll()}
              disabled={isBusy}
              title="Terminate all active shell sessions"
            >
              <Square size={13} />
              Terminate all
            </button>
          ) : null}
          {props.actions}
        </div>
      </div>

      {props.error || actionError ? <div className="error-banner">{actionError ?? props.error}</div> : null}
      {!props.isLoading && props.items.length === 0 ? (
        <div className="task-list-empty persistent-shells-empty">{props.emptyMessage}</div>
      ) : null}
      <div className="persistent-shell-list" aria-live="polite">
        {props.items.map((shell) => (
          <ShellCard
            key={shell.id}
            shell={shell}
            disabled={isBusy}
            onTerminate={(sessionId) => void handleTerminate(sessionId)}
          />
        ))}
      </div>
    </article>
  );
}
