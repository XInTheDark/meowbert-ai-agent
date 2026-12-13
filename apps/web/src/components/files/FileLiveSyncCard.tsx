import { ArrowDownToLine, ArrowUpToLine, ExternalLink, Link2Off } from "lucide-react";
import type { EnvironmentFileEntry, EnvironmentFileLiveSyncStatus } from "../../lib/types";

type LiveSyncSummary = NonNullable<EnvironmentFileEntry["liveSync"]>;

function formatLiveSyncProviderLabel(provider: LiveSyncSummary["provider"]): string {
  if (provider === "google-drive") {
    return "Google Drive";
  }
  if (provider === "pcloud") {
    return "pCloud";
  }
  if (provider === "rclone") {
    return "rclone";
  }
  return "OneDrive";
}

function formatLiveSyncStatusLabel(status: EnvironmentFileLiveSyncStatus["status"]): string {
  switch (status) {
    case "synced":
      return "Synced";
    case "local_modified":
      return "Local changes";
    case "remote_modified":
      return "Remote changed";
    case "conflict":
      return "Conflict";
    case "missing_local":
      return "Local missing";
    case "missing_remote":
      return "Remote missing";
    case "error":
      return "Error";
    default:
      return status;
  }
}

/** The live-sync status and pull/push/open/unlink controls for a file linked to a cloud source. */
export function FileLiveSyncCard(props: {
  summary: LiveSyncSummary;
  status: EnvironmentFileLiveSyncStatus | null;
  isStatusLoading: boolean;
  isMutating: boolean;
  onPull?: (force?: boolean) => void;
  onPush?: (force?: boolean) => void;
  onOpenRemote?: () => void;
  onUnlink?: () => void;
}) {
  const liveSyncStatus = props.status;
  const remoteUrl = liveSyncStatus?.remote?.webUrl ?? props.summary.remoteWebUrl ?? null;
  const providerLabel = formatLiveSyncProviderLabel(props.summary.provider);
  const liveSyncNoun = (liveSyncStatus?.link.linkKind ?? props.summary.linkKind) === "folder" ? "folder" : "file";

  return (
    <section
      className="section-card"
      style={{
        marginBottom: "1rem",
        padding: "0.85rem",
        boxShadow: "none",
        background: "var(--surface-muted)"
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontWeight: 600 }}>Live sync</div>
          <div className="muted-text" style={{ fontSize: "0.82rem" }}>
            {props.isStatusLoading
              ? "Checking status…"
              : liveSyncStatus
                ? formatLiveSyncStatusLabel(liveSyncStatus.status)
                : `Linked to ${providerLabel}`}
          </div>
        </div>
        {liveSyncStatus ? (
          <span className={`badge ${liveSyncStatus.status === "synced" ? "success" : liveSyncStatus.status === "error" || liveSyncStatus.status === "conflict" ? "danger" : "muted"}`}>
            {formatLiveSyncStatusLabel(liveSyncStatus.status)}
          </span>
        ) : (
          <span className="badge muted">Live</span>
        )}
      </div>

      <div className="muted-text" style={{ marginTop: "0.6rem", fontSize: "0.82rem" }}>
        Remote {liveSyncNoun}: {liveSyncStatus?.remote?.name ?? props.summary.remoteName}
      </div>
      {liveSyncStatus?.message ? (
        <div className="muted-text" style={{ marginTop: "0.45rem", fontSize: "0.82rem" }}>
          {liveSyncStatus.message}
        </div>
      ) : null}
      {!liveSyncStatus?.message && props.summary.lastSyncError ? (
        <div className="muted-text" style={{ marginTop: "0.45rem", fontSize: "0.82rem" }}>
          Last error: {props.summary.lastSyncError}
        </div>
      ) : null}

      <div className="row-actions" style={{ marginTop: "0.8rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn ghost"
          disabled={props.isMutating || props.isStatusLoading || !liveSyncStatus?.canPull}
          onClick={() => props.onPull?.(false)}
        >
          <ArrowDownToLine size={14} />
          Pull
        </button>
        {liveSyncStatus?.supportsForcePull ? (
          <button
            type="button"
            className="btn ghost"
            disabled={props.isMutating || props.isStatusLoading}
            onClick={() => props.onPull?.(true)}
          >
            <ArrowDownToLine size={14} />
            Force pull
          </button>
        ) : null}
        <button
          type="button"
          className="btn ghost"
          disabled={props.isMutating || props.isStatusLoading || !liveSyncStatus?.canPush}
          onClick={() => props.onPush?.(false)}
        >
          <ArrowUpToLine size={14} />
          Push
        </button>
        {liveSyncStatus?.supportsForcePush ? (
          <button
            type="button"
            className="btn ghost"
            disabled={props.isMutating || props.isStatusLoading}
            onClick={() => props.onPush?.(true)}
          >
            <ArrowUpToLine size={14} />
            Force push
          </button>
        ) : null}
        {remoteUrl ? (
          <button
            type="button"
            className="btn ghost"
            disabled={props.isMutating}
            onClick={() => props.onOpenRemote?.()}
          >
            <ExternalLink size={14} />
            Open in {providerLabel}
          </button>
        ) : null}
        <button
          type="button"
          className="btn ghost"
          disabled={props.isMutating}
          onClick={() => props.onUnlink?.()}
        >
          <Link2Off size={14} />
          Unlink
        </button>
      </div>
    </section>
  );
}
