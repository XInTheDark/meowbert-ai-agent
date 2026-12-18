import type { JSX } from "react";
import { Bell } from "lucide-react";
import type { useNotificationPreferences } from "./useNotificationPreferences";

export function NotificationOptionsPanel(props: {
  preferences: ReturnType<typeof useNotificationPreferences>;
  isDesktop: boolean;
}): JSX.Element {
  const { preferences, isDesktop } = props;
  const { settings, setSettings, permissionState, isRequestingPermission } = preferences;
  return (
    <div className="info-panel notifications-options-panel">
      <label className="notifications-option-row">
        <input
          type="checkbox"
          checked={settings.enablePushNotifications}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              enablePushNotifications: event.target.checked
            }))
          }
        />
        <div>
          <strong>{isDesktop ? "Enable desktop notifications" : "Enable browser notifications"}</strong>
          <p className="muted-text">
            {isDesktop
              ? "Show desktop alerts for task responses and scheduled runs."
              : "Show browser alerts for task responses even when the tab is closed."}
          </p>
        </div>
      </label>

      <label className="notifications-option-row">
        <input
          type="checkbox"
          checked={settings.notifyOnBackgroundResponses}
          onChange={(event) =>
            setSettings((current) => ({
              ...current,
              notifyOnBackgroundResponses: event.target.checked
            }))
          }
          disabled={!settings.enablePushNotifications}
        />
        <div>
          <strong>Notify for background task responses</strong>
          <p className="muted-text">
            Alert when a task finishes after you leave its page.
          </p>
        </div>
      </label>

      <div className="notifications-permission-row">
        <p className="muted-text">{preferences.permissionDescription}</p>
        {permissionState !== "granted" && permissionState !== "unsupported" ? (
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              void preferences.requestNotificationPermission();
            }}
            disabled={isRequestingPermission}
          >
            <Bell size={15} />
            {isRequestingPermission ? "Requesting…" : "Allow notifications"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
