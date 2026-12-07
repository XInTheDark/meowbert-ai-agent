import { useEffect, useMemo, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { BrowserNotificationSettings, FlashMessage } from "../../../lib/types";
import {
  readBrowserNotificationSettings,
  readReadWorkspaceNotificationIds,
  writeBrowserNotificationSettings
} from "../../../lib/notificationSettings";
import { syncWebPushSubscription } from "../../../lib/webPush";

type NotificationPermissionState = NotificationPermission | "unsupported";

interface NotificationPlatform {
  requestNotificationPermission: () => Promise<NotificationPermissionState>;
}

function describePermission(permissionState: NotificationPermissionState, isDesktop: boolean): string {
  if (permissionState === "unsupported") {
    return isDesktop
      ? "Desktop notifications are not available on this device."
      : "Browser notifications are not supported in this browser.";
  }
  if (permissionState === "granted") {
    return isDesktop ? "Desktop notifications are enabled." : "Browser notifications are enabled.";
  }
  if (permissionState === "denied") {
    return isDesktop
      ? "Desktop notifications are blocked on this device."
      : "Browser notifications are blocked. Enable them in browser site settings.";
  }

  return isDesktop
    ? "Desktop notifications are available but not yet enabled."
    : "Browser notifications are available but not yet allowed.";
}

/**
 * This device's notification settings and permission. Settings are saved locally, and in a browser with
 * permission they also keep the web push subscription in step.
 */
export function useNotificationPreferences(input: {
  api: ApiClient;
  platform: NotificationPlatform;
  isDesktop: boolean;
  setFlash: (flash: FlashMessage | null) => void;
}) {
  const { api, platform, isDesktop, setFlash } = input;
  const [settings, setSettings] = useState<BrowserNotificationSettings>(() => readBrowserNotificationSettings());
  const [permissionState, setPermissionState] = useState<NotificationPermissionState>("unsupported");
  const [isRequestingPermission, setIsRequestingPermission] = useState(false);
  const permissionDescription = useMemo(() => describePermission(permissionState, isDesktop), [isDesktop, permissionState]);

  useEffect(() => {
    writeBrowserNotificationSettings(settings);
    if (!isDesktop && permissionState === "granted") {
      void syncWebPushSubscription(
        api,
        settings.enablePushNotifications,
        settings.notifyOnBackgroundResponses
      );
    }
  }, [api, isDesktop, permissionState, settings]);

  async function requestNotificationPermission(): Promise<void> {
    if (permissionState === "unsupported") {
      return;
    }

    setIsRequestingPermission(true);
    try {
      const result = await platform.requestNotificationPermission();
      setPermissionState(result);
      if (result === "granted") {
        setFlash({ tone: "success", text: isDesktop ? "Desktop notifications enabled." : "Browser notifications enabled." });
        if (!isDesktop) {
          void syncWebPushSubscription(
            api,
            settings.enablePushNotifications,
            settings.notifyOnBackgroundResponses
          );
        }
      } else if (result === "denied") {
        setFlash({ tone: "error", text: isDesktop ? "Desktop notifications denied." : "Browser notifications denied by the browser." });
      }
    } finally {
      setIsRequestingPermission(false);
    }
  }

  return {
    settings,
    setSettings,
    permissionState,
    setPermissionState,
    permissionDescription,
    isRequestingPermission,
    requestNotificationPermission
  };
}

/** Picks up settings, read marks and permission changed in another tab or while this page was hidden. */
export function useSyncNotificationStateFromStorage(input: {
  platform: { getNotificationPermission: () => Promise<NotificationPermissionState> };
  setSettings: (settings: BrowserNotificationSettings) => void;
  setReadNotificationIds: (ids: Set<string>) => void;
  setPermissionState: (permission: NotificationPermissionState) => void;
}): void {
  const { platform, setSettings, setReadNotificationIds, setPermissionState } = input;
  useEffect(() => {
    const syncNotificationState = () => {
      setSettings(readBrowserNotificationSettings());
      setReadNotificationIds(readReadWorkspaceNotificationIds());
      void platform.getNotificationPermission().then((permission) => setPermissionState(permission));
    };

    syncNotificationState();
    window.addEventListener("storage", syncNotificationState);
    document.addEventListener("visibilitychange", syncNotificationState);
    return () => {
      window.removeEventListener("storage", syncNotificationState);
      document.removeEventListener("visibilitychange", syncNotificationState);
    };
  }, [platform, setPermissionState, setReadNotificationIds, setSettings]);
}
