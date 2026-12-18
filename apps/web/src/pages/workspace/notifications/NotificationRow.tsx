import type { JSX } from "react";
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
  const metaParts = [
    item.environment_name,
    item.channel,
    item.task_type && item.task_type !== "standard" ? formatTaskTypeLabel(item.task_type) : null
  ].filter(Boolean);

  return (
    <div className={`event-row notification-row${isRead ? " is-read" : " is-unread"}`}>
      <header>
        <div className="notification-row-title">
          {!isRead ? <span className="notification-unread-dot" aria-label="Unread" /> : null}
          <strong>{item.task_title ?? "Untitled task"}</strong>
        </div>
        <span title={formatDateTime(item.created_at)}>{formatRelative(item.created_at)}</span>
      </header>
      <div className="event-meta-row">
        <span className={badgeClass(statusToBadgeStatus(item.status))}>{item.status}</span>
        {metaParts.length > 0 ? (
          <span className="muted-text notification-row-meta">{metaParts.join(" · ")}</span>
        ) : null}
      </div>
      {item.preview ? (
        <pre className="event-command-block notification-preview-block">{item.preview}</pre>
      ) : null}
      {item.detail ? (
        <p className="muted-text notification-detail-text">{item.detail}</p>
      ) : null}
      <div className="notification-row-footer">
        <div className="row-actions">
          {!isRead ? (
            <button type="button" className="btn ghost" onClick={props.onMarkRead}>
              Mark read
            </button>
          ) : null}
          <button type="button" className="btn ghost" onClick={props.onOpenTask}>
            Open task
          </button>
        </div>
      </div>
    </div>
  );
}
