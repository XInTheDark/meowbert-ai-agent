import { useCallback, useMemo, useState } from "react";
import type { WorkspaceNotification } from "../../../lib/types";
import { readReadWorkspaceNotificationIds, writeReadWorkspaceNotificationIds } from "../../../lib/notificationSettings";

/** Which notifications this browser has marked read; saved in local storage. */
export function useNotificationReadState(notifications: WorkspaceNotification[]) {
  const [readNotificationIds, setReadNotificationIds] = useState<Set<string>>(() => readReadWorkspaceNotificationIds());
  const unreadNotifications = useMemo(
    () => notifications.filter((item) => !readNotificationIds.has(item.id)),
    [notifications, readNotificationIds]
  );

  const markNotificationRead = useCallback((notificationId: string) => {
    setReadNotificationIds((current) => {
      if (current.has(notificationId)) {
        return current;
      }
      const next = new Set(current);
      next.add(notificationId);
      writeReadWorkspaceNotificationIds(next);
      return next;
    });
  }, []);

  const markAllUnreadRead = useCallback(() => {
    setReadNotificationIds((current) => {
      let changed = false;
      const next = new Set(current);
      for (const notification of unreadNotifications) {
        if (next.has(notification.id)) {
          continue;
        }
        next.add(notification.id);
        changed = true;
      }
      if (!changed) {
        return current;
      }
      writeReadWorkspaceNotificationIds(next);
      return next;
    });
  }, [unreadNotifications]);

  return { readNotificationIds, setReadNotificationIds, unreadNotifications, markNotificationRead, markAllUnreadRead };
}
