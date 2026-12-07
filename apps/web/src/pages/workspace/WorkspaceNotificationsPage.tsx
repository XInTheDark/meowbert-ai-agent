import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronUp, RefreshCw, SlidersHorizontal } from "lucide-react";
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { InlineProgressBar } from "../../components/InlineProgressBar";
import { useAppRuntime } from "../../contexts/AppRuntimeContext";
import type { WorkspaceNotification } from "../../lib/types";
import { NotificationOptionsPanel } from "./notifications/NotificationOptionsPanel";
import { NotificationRow } from "./notifications/NotificationRow";
import { useNotificationReadState } from "./notifications/useNotificationReadState";
import { useNotificationPreferences, useSyncNotificationStateFromStorage } from "./notifications/useNotificationPreferences";
import { usePollWorkspaceNotifications, useWorkspaceNotificationFeed } from "./notifications/useWorkspaceNotificationFeed";

export function WorkspaceNotificationsPage() {
  const { api, activeWorkspaceId, setFlash } = useWorkspaceApp();
  const { platform, capabilities } = useAppRuntime();
  const navigate = useNavigate();
  const [isOptionsOpen, setIsOptionsOpen] = useState(false);
  const [showRead, setShowRead] = useState(false);
  const feed = useWorkspaceNotificationFeed(api, activeWorkspaceId);
  const readState = useNotificationReadState(feed.notifications);
  const { unreadNotifications } = readState;
  const visibleNotifications = useMemo(
    () => (showRead ? feed.notifications : unreadNotifications),
    [feed.notifications, showRead, unreadNotifications]
  );
  const unreadCount = unreadNotifications.length;
  const preferences = useNotificationPreferences({ api, platform, isDesktop: capabilities.isDesktop, setFlash });
  useSyncNotificationStateFromStorage({
    platform,
    setSettings: preferences.setSettings,
    setReadNotificationIds: readState.setReadNotificationIds,
    setPermissionState: preferences.setPermissionState
  });
  usePollWorkspaceNotifications(feed);

  const { markNotificationRead } = readState;
  const openNotificationTask = useCallback((notification: WorkspaceNotification) => {
    markNotificationRead(notification.id);
    navigate(`/app/${activeWorkspaceId}/projects/${notification.environment_id}/tasks/${notification.task_id}`);
  }, [activeWorkspaceId, markNotificationRead, navigate]);

  if (!activeWorkspaceId) {
    return (
      <section className="page-content settings-page">
        <article className="section-card empty-card">
          <h3>Workspace unavailable</h3>
          <p>Select a workspace to view notifications.</p>
        </article>
      </section>
    );
  }

  return (
    <section className="page-content settings-page">
      <article className="section-card">
        <div className="section-head" data-onboarding-id="notifications-header">
          <h3>Notifications</h3>
          <button
            type="button"
            className="btn ghost icon-btn"
            onClick={feed.refresh}
            disabled={feed.isLoading}
            title="Refresh"
            aria-label="Refresh notifications"
          >
            <RefreshCw size={15} />
          </button>
        </div>

        <div className="notifications-toolbar">
          <button
            type="button"
            className="btn ghost"
            onClick={() => setIsOptionsOpen((current) => !current)}
          >
            <SlidersHorizontal size={15} />
            Options
            {isOptionsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          <span className="muted-text notifications-count">
            {unreadCount} unread
          </span>
          <label className="muted-text notifications-toggle-label">
            <input type="checkbox" checked={showRead} onChange={(event) => setShowRead(event.target.checked)} />
            Show read
          </label>
          {unreadCount > 0 ? (
            <button type="button" className="btn ghost" onClick={readState.markAllUnreadRead}>
              Mark all read
            </button>
          ) : null}
        </div>

        {isOptionsOpen ? <NotificationOptionsPanel preferences={preferences} isDesktop={capabilities.isDesktop} /> : null}

        {feed.loadError ? <p className="error-text notifications-error">{feed.loadError}</p> : null}

        <div className="event-list notifications-feed">
          {feed.isLoading ? <InlineProgressBar pin="top" /> : null}
          {!feed.isLoading && feed.notifications.length === 0 ? <p className="empty-hint">No notifications yet.</p> : null}
          {!feed.isLoading && feed.notifications.length > 0 && visibleNotifications.length === 0 ? (
            <p className="empty-hint">No unread notifications.</p>
          ) : null}
          {!feed.isLoading && visibleNotifications.map((item) => (
            <NotificationRow
              key={item.id}
              item={item}
              isRead={readState.readNotificationIds.has(item.id)}
              onMarkRead={() => readState.markNotificationRead(item.id)}
              onOpenTask={() => openNotificationTask(item)}
            />
          ))}
        </div>
      </article>
    </section>
  );
}
