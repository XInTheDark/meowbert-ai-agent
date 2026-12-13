import { useCallback, useEffect, useRef } from "react";
import { useVisibleInterval } from "../hooks/useVisibleInterval";
import { createApiClient } from "../lib/api";
import { isSessionRenewalDue } from "../lib/sessionToken";

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/**
 * Swaps an ageing session token for a fresh one, when the app opens and while it stays open, so
 * the session only runs out for someone who has been away for weeks. A failed renewal keeps the
 * current token: if that one is no longer accepted, the next request signs the user out.
 */
export function useSessionRenewal(token: string | null, onToken: (token: string) => void): void {
  const currentToken = useRef(token);
  currentToken.current = token;

  const renew = useCallback(async (): Promise<void> => {
    if (!token || !isSessionRenewalDue(token, Date.now())) return;
    try {
      const renewed = await createApiClient(token).post<{ token?: string }>("/api/auth/session/renew");
      // Signing out or switching account while the request ran must not be undone by its answer.
      if (renewed.token && currentToken.current === token) onToken(renewed.token);
    } catch {
      // Offline or already expired: nothing to renew.
    }
  }, [token, onToken]);

  useEffect(() => {
    void renew();
  }, [renew]);
  useVisibleInterval(renew, token ? CHECK_INTERVAL_MS : null);
}
