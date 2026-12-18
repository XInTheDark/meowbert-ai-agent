import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { AppRoutes } from "./app/AppRoutes";
import { useHostRuntime } from "./app/useHostRuntime";
import { useSessionRenewal } from "./app/useSessionRenewal";
import { DesktopComputerExecutorBridge } from "./components/desktop/DesktopComputerExecutorBridge";
import { LoadingScreen } from "./components/LoadingScreen";
import { AppRuntimeContext } from "./contexts/AppRuntimeContext";
import { DesktopOpenInBrowserListener } from "./desktop/DesktopOpenInBrowserListener";
import { DesktopTabsProvider } from "./desktop/tabs/DesktopTabsProvider";
import { platform } from "./desktop/platform";
import { usePublicServerConfig } from "./hooks/usePublicServerConfig";
import { useThemePreference } from "./hooks/useThemePreference";
import { createApiClient } from "./lib/api";
import { readBrowserNotificationSettings } from "./lib/notificationSettings";
import type { FlashMessage } from "./lib/types";
import { syncWebPushSubscription, unsubscribeWebPushSubscription } from "./lib/webPush";
import { preloadDeferredModules } from "./lazyPages";

function DesktopNavigateListener() {
  const navigate = useNavigate();
  useEffect(() => platform.onNavigateRequested((route) => navigate(route)), [navigate]);
  return null;
}

function FlashToast(props: { flash: FlashMessage | null; onDismiss: () => void }) {
  const { flash, onDismiss } = props;
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(onDismiss, 5000);
    return () => clearTimeout(timer);
  }, [flash, onDismiss]);
  if (!flash) return null;
  return (
    <div className={`toast ${flash.tone}`}>
      <span>{flash.text}</span>
      <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss message">×</button>
    </div>
  );
}

export function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const runtime = useHostRuntime();
  const { token, activeServerProfile, persistAuthToken } = runtime;
  const [flash, setFlash] = useState<FlashMessage | null>(null);
  const serverBaseUrl = activeServerProfile?.baseUrl ?? null;
  const requiresServerSelection = platform.capabilities.supportsServerProfiles && activeServerProfile === null;
  const { themeMode, setThemeMode } = useThemePreference({ token, serverBaseUrl });
  const { config: publicServerConfig, refresh: refreshPublicServerConfig } = usePublicServerConfig(serverBaseUrl);
  const dismissFlash = useCallback(() => setFlash(null), []);
  const handleTabLimit = useCallback(() => setFlash({ tone: "error", text: "Close a tab to open another." }), []);

  useEffect(() => {
    if (token) preloadDeferredModules();
  }, [token]);

  useEffect(() => {
    if (!token || !serverBaseUrl || platform.capabilities.isDesktop) return;
    const settings = readBrowserNotificationSettings();
    void syncWebPushSubscription(createApiClient(token), settings.enablePushNotifications, settings.notifyOnBackgroundResponses);
  }, [serverBaseUrl, token]);

  const handleSessionExpired = useCallback(async (): Promise<void> => {
    if (token && !platform.capabilities.isDesktop) void unsubscribeWebPushSubscription(createApiClient(token));
    await persistAuthToken(null);
  }, [persistAuthToken, token]);

  // Signing out on purpose starts clean: the next sign-in opens home, not the page left behind.
  const handleLogout = useCallback((): void => {
    void handleSessionExpired().then(() => navigate("/auth", { replace: true }));
  }, [handleSessionExpired, navigate]);

  const handleToken = useCallback((nextToken: string): void => {
    void persistAuthToken(nextToken);
  }, [persistAuthToken]);
  useSessionRenewal(token, handleToken);

  const runtimeContextValue = useMemo(() => ({
    platform,
    capabilities: platform.capabilities,
    serverProfilesState: runtime.serverProfilesState,
    activeServerProfile,
    saveServerProfilesState: runtime.saveServerProfilesState,
    shortcutPreferences: runtime.shortcutPreferences,
    saveShortcutPreferences: runtime.saveShortcutPreferences,
    activeContext: runtime.activeContext,
    saveActiveContext: runtime.saveActiveContext,
    publicServerConfig,
    refreshPublicServerConfig
  }), [runtime.serverProfilesState, activeServerProfile, runtime.saveServerProfilesState, runtime.shortcutPreferences,
    runtime.saveShortcutPreferences, runtime.activeContext, runtime.saveActiveContext, publicServerConfig, refreshPublicServerConfig]);

  if (runtime.isBootstrapping) {
    return <LoadingScreen label="Loading Meowbert..." />;
  }

  return (
    <AppRuntimeContext.Provider value={runtimeContextValue}>
      <DesktopNavigateListener />
      <DesktopOpenInBrowserListener platform={platform} publicServerConfig={publicServerConfig} serverBaseUrl={serverBaseUrl} setFlash={setFlash} />
      <DesktopComputerExecutorBridge
        token={token}
        enabled={!requiresServerSelection && location.pathname !== "/desktop/quick-agent"}
        platform={platform}
      />
      <div className="page-root">
        <FlashToast flash={flash} onDismiss={dismissFlash} />
        <DesktopTabsProvider
          enabled={platform.capabilities.isDesktop}
          serverId={activeServerProfile?.id ?? null}
          platform={platform}
          onTabLimit={handleTabLimit}
        >
          <AppRoutes
            token={token}
            serverBaseUrl={serverBaseUrl}
            requiresServerSelection={requiresServerSelection}
            isRuntimeRefreshing={runtime.isRefreshing}
            themeMode={themeMode}
            setThemeMode={setThemeMode}
            setFlash={setFlash}
            onToken={handleToken}
            onLogout={handleLogout}
            onSessionExpired={handleSessionExpired}
          />
        </DesktopTabsProvider>
      </div>
    </AppRuntimeContext.Provider>
  );
}
