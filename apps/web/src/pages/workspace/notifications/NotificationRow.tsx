import type { WorkspaceNotification } from "../../../lib/types";
import { badgeClass, formatDateTime, formatRelative, formatTaskTypeLabel } from "../../../lib/utils";

function statusToBadgeStatus(status: string): string {
  if (status === "sent") {
    return "succeeded";
  }
  if (status === "failed") {
    return "failed";
  }
  if (status === "suppressed" || status === "skipped") {
    return "cancelled";
  }

  return "muted";
}

export function NotificationRow(props: {
  item: WorkspaceNotification;
  isRead: boolean;
  onMarkRead: () => void;
  onOpenTask: () => void;
}): JSX.Element {
  const { item, isRead } = props;
  return (
    <div
      className="event-row"
      style={{
        opacity: isRead ? 0.76 : 1,
        borderColor: isRead
          ? "var(--border)"
          : "color-mix(in srgb, var(--brand) 34%, var(--border))"
      }}
    >
      <header>
        <strong>{item.task_title ?? "Untitled task"}</strong>
        <span>{formatRelative(item.created_at)}</span>
      </header>
      <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
        <span className={badgeClass(statusToBadgeStatus(item.status))}>{item.status}</span>
        <span className="badge muted">{item.channel}</span>
        <span className="badge muted">{formatTaskTypeLabel(item.task_type)}</span>
        <span className={`badge ${isRead ? "muted" : "succeeded"}`}>{isRead ? "read" : "unread"}</span>
        <span className="muted-text" style={{ fontSize: "0.82rem" }}>
          {item.environment_name}
        </span>
      </div>
      {item.preview ? (
        <pre style={{ fontSize: "0.8rem", maxHeight: "120px" }}>{item.preview}</pre>
      ) : null}
      {item.detail ? (
        <p className="muted-text" style={{ margin: 0, fontSize: "0.82rem" }}>{item.detail}</p>
      ) : null}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.8rem", flexWrap: "wrap" }}>
        <span className="muted-text" style={{ fontSize: "0.78rem" }}>
          {formatDateTime(item.created_at)}
        </span>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
          {!isRead ? (
            <button
              type="button"
              className="btn ghost"
              onClick={props.onMarkRead}
            >
              Mark read
            </button>
          ) : null}
          <button
            type="button"
            className="btn ghost"
            onClick={props.onOpenTask}
          >
            Open task
          </button>
        </div>
      </div>
    </div>
  );
}
