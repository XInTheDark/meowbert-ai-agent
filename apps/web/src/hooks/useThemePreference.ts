import { useEffect, useRef, useState } from "react";
import { createApiClient } from "../lib/api";
import { syncThemeBranding } from "../lib/brand";
import { applyDocumentTheme, normalizeThemeMode, resolveTheme } from "../lib/theme";
import { readStoredTheme, themeAtBoot, THEME_KEY } from "../lib/theme-preference";
import type { ThemeMode } from "../lib/types";

// Browsing themes in the picker applies each one at once; only the one that stays is saved.
const SAVE_DELAY_MS = 600;

/**
 * The chosen theme: applied to the page, kept in this browser, and synced with the signed-in
 * account. A choice already stored in this browser wins over the account's saved one. Nothing is
 * saved for a session until its saved choice has loaded, so signing in never overwrites a
 * different account with the theme left on screen.
 */
export function useThemePreference(session: { token: string | null; serverBaseUrl: string | null }) {
  const [hasStoredThemeAtBoot] = useState(() => readStoredTheme() !== undefined);
  const [themeMode, setThemeMode] = useState<ThemeMode>(themeAtBoot);
  const sessionKey = session.token && session.serverBaseUrl ? `${session.serverBaseUrl}\n${session.token}` : null;
  const [loadedSessionKey, setLoadedSessionKey] = useState<string | null>(null);
  const savedThemeRef = useRef<ThemeMode | null>(null);

  useAppliedTheme(themeMode);

  useEffect(() => {
    if (!sessionKey || !session.token) return;
    let cancelled = false;
    savedThemeRef.current = null;
    void createApiClient(session.token)
      .get<{ user: { theme_preference?: string | null } }>("/api/auth/me")
      .then((response) => {
        if (cancelled) return;
        const saved = normalizeThemeMode(response.user.theme_preference) ?? null;
        savedThemeRef.current = saved;
        if (!hasStoredThemeAtBoot && saved) setThemeMode(saved);
      })
      .catch(() => {
        // The local choice still applies; it is saved once the account is reachable.
      })
      .finally(() => {
        if (!cancelled) setLoadedSessionKey(sessionKey);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionKey]);

  useEffect(() => {
    if (!sessionKey || !session.token || loadedSessionKey !== sessionKey || savedThemeRef.current === themeMode) return;
    const api = createApiClient(session.token);
    const timer = window.setTimeout(() => {
      savedThemeRef.current = themeMode;
      void api.patch("/api/auth/preferences", { themePreference: themeMode }).catch(() => {
        savedThemeRef.current = null;
      });
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [sessionKey, loadedSessionKey, themeMode]);

  return { themeMode, setThemeMode };
}

/** Paints the page in the chosen theme, remembers it in this browser and follows the device for System. */
function useAppliedTheme(themeMode: ThemeMode): void {
  useEffect(() => {
    try {
      localStorage.setItem(THEME_KEY, themeMode);
    } catch {
      // The in-memory choice still works when browser storage is unavailable.
    }
    applyDocumentTheme(resolveTheme(themeMode));
    syncThemeBranding();
    if (themeMode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const followDevice = () => {
      applyDocumentTheme(resolveTheme("system"));
      syncThemeBranding();
    };
    media.addEventListener("change", followDevice);
    return () => media.removeEventListener("change", followDevice);
  }, [themeMode]);
}
