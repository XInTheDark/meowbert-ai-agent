import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_DESKTOP_SHORTCUT_PREFERENCES,
  sanitizeDesktopShortcutPreferences,
  type DesktopShortcutPreferences
} from "../desktop/desktopShortcuts";
import {
  platform,
  resolveActiveServerProfile,
  sanitizeDesktopActiveContext,
  type DesktopActiveContext,
  type ServerProfilesState
} from "../desktop/platform";
import { invalidateApiCache } from "../lib/api-cache";
import { defaultApiBaseUrl, setRuntimeApiBaseUrl } from "../lib/runtime";

/**
 * What the app needs from its host before anything renders: the session token, the selected
 * server, and (on desktop) shortcut and context preferences. Reloaded when the quick agent opens,
 * since it can sign in or switch servers on its own.
 */
export function useHostRuntime() {
  const [token, setToken] = useState<string | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [serverProfilesState, setServerProfilesState] = useState<ServerProfilesState>({ profiles: [], activeProfileId: null });
  const [shortcutPreferences, setShortcutPreferences] = useState<DesktopShortcutPreferences>({ ...DEFAULT_DESKTOP_SHORTCUT_PREFERENCES });
  const [activeContext, setActiveContext] = useState<DesktopActiveContext>({ workspaceId: null, environmentId: null });
  const activeServerProfile = useMemo(() => resolveActiveServerProfile(serverProfilesState), [serverProfilesState]);

  useEffect(() => {
    let cancelled = false;
    let version = 0;
    async function bootstrap(initial = false): Promise<void> {
      const current = ++version;
      if (initial) setIsBootstrapping(true);
      setIsRefreshing(true);
      try {
        const data = await platform.getBootstrapData();
        if (cancelled || current !== version) return;
        setRuntimeApiBaseUrl(resolveActiveServerProfile(data.serverProfilesState)?.baseUrl ?? defaultApiBaseUrl());
        setToken(data.token);
        setServerProfilesState(data.serverProfilesState);
        setShortcutPreferences(sanitizeDesktopShortcutPreferences(data.shortcutPreferences));
        setActiveContext(sanitizeDesktopActiveContext(data.activeContext));
      } finally {
        if (!cancelled && current === version) {
          setIsBootstrapping(false);
          setIsRefreshing(false);
        }
      }
    }
    void bootstrap(true);
    const unsubscribe = platform.onQuickAgentActivated(() => { void bootstrap(); });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    setRuntimeApiBaseUrl(activeServerProfile?.baseUrl ?? defaultApiBaseUrl());
  }, [activeServerProfile?.baseUrl]);

  const saveServerProfilesState = useCallback(async (nextState: ServerProfilesState): Promise<void> => {
    const saved = await platform.saveServerProfilesState(nextState);
    setRuntimeApiBaseUrl(resolveActiveServerProfile(saved)?.baseUrl ?? defaultApiBaseUrl());
    setServerProfilesState(saved);
  }, []);

  const saveShortcutPreferences = useCallback(async (nextState: DesktopShortcutPreferences): Promise<void> => {
    setShortcutPreferences(await platform.saveShortcutPreferences(nextState));
  }, []);

  const saveActiveContext = useCallback(async (nextState: DesktopActiveContext): Promise<void> => {
    setActiveContext(await platform.saveActiveContext(nextState));
  }, []);

  const persistAuthToken = useCallback(async (nextToken: string | null): Promise<void> => {
    await platform.saveAuthToken(nextToken);
    if (nextToken !== token) invalidateApiCache();
    setToken(nextToken);
  }, [token]);

  return {
    token,
    isBootstrapping,
    isRefreshing,
    serverProfilesState,
    activeServerProfile,
    saveServerProfilesState,
    shortcutPreferences,
    saveShortcutPreferences,
    activeContext,
    saveActiveContext,
    persistAuthToken
  };
}
