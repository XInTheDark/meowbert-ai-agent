import { useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api";
import { resolveScreenFromQuery, type AuthScreen, type RegistrationStatus } from "./authScreens";

/**
 * Which auth screen shows. Email links pick their screen, a server with no users opens on sign up, and sign up
 * falls back to sign in when the server has turned it off.
 */
export function useAuthScreen(api: ApiClient, search: string) {
  const initialFromQuery = resolveScreenFromQuery(search);
  const [screen, setScreen] = useState<AuthScreen>(initialFromQuery.screen ?? "login");
  const [queryToken, setQueryToken] = useState<string | null>(initialFromQuery.token);
  const [registrationStatus, setRegistrationStatus] = useState<RegistrationStatus | null>(null);
  const canRegister = registrationStatus?.enabled ?? true;
  const forgotPasswordEnabled = registrationStatus?.forgotPasswordEnabled ?? true;
  const openedFromEmailLink = initialFromQuery.screen !== null;

  useEffect(() => {
    let cancelled = false;

    api
      .get<RegistrationStatus>("/api/auth/registration")
      .then((status) => {
        if (!cancelled) {
          setRegistrationStatus(status);
          if (!status.hasUsers && !openedFromEmailLink) {
            setScreen("register");
          }
        }
      })
      .catch(() => {
        // If this request fails, keep registration and forgot-password enabled in UI
        // to avoid blocking access because of transient network issues.
      });

    return () => {
      cancelled = true;
    };
    // Only the first render's link decides whether an empty server opens on sign up.
  }, [api]);

  useEffect(() => {
    const fromQuery = resolveScreenFromQuery(search);
    if (fromQuery.screen) {
      setScreen(fromQuery.screen);
      setQueryToken(fromQuery.token);
    }
  }, [search]);

  useEffect(() => {
    if (!canRegister && screen === "register") {
      setScreen("login");
    }
  }, [canRegister, screen]);

  return { screen, setScreen, queryToken, setQueryToken, registrationStatus, canRegister, forgotPasswordEnabled };
}
