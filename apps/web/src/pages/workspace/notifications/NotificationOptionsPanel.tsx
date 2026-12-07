import { Bell } from "lucide-react";
import type { useNotificationPreferences } from "./useNotificationPreferences";

export function NotificationOptionsPanel(props: {
  preferences: ReturnType<typeof useNotificationPreferences>;
  isDesktop: boolean;
}): JSX.Element {
  const { preferences, isDesktop } = props;
  const { settings, setSettings, permissionState, isRequestingPermission } = preferences;
  return (
    <div className="section-card" style={{ marginTop: "0.7rem", background: "var(--surface-muted)" }}>
      <div style={{ display: "grid", gap: "0.8rem" }}>
        <label style={{ display: "flex", gap: "0.65rem", alignItems: "flex-start" }}>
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
            <p className="muted-text" style={{ margin: 0 }}>
              {isDesktop
                ? "Receive desktop notifications for task responses and scheduled runs."
                : "Receive browser notifications for task responses even when the tab is closed."}
            </p>
          </div>
        </label>

        <label style={{ display: "flex", gap: "0.65rem", alignItems: "flex-start" }}>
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
            <p className="muted-text" style={{ margin: 0 }}>
              When you leave a task page before it finishes, show a notification when its response arrives.
            </p>
          </div>
        </label>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.8rem" }}>
          <p className="muted-text" style={{ margin: 0 }}>{preferences.permissionDescription}</p>
          {permissionState !== "granted" && permissionState !== "unsupported" ? (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                void preferences.requestNotificationPermission();
              }}
              disabled={isRequestingPermission}
            >
              <Bell size={16} />
              {isRequestingPermission ? "Requesting..." : "Allow notifications"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
