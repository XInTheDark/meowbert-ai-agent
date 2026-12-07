import { useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api";
import type { AuthScreen } from "./authScreens";
import type { AuthRequestState } from "./useAuthFormState";

/** An unsubscribe link unsubscribes as soon as its screen opens; returns the server's confirmation. */
export function useNewsletterUnsubscribe(api: ApiClient, screen: AuthScreen, queryToken: string | null, request: AuthRequestState): string | null {
  const [unsubscribeMessage, setUnsubscribeMessage] = useState<string | null>(null);
  const { setIsSubmitting, setError } = request;

  useEffect(() => {
    if (screen !== "unsubscribe" || !queryToken) {
      return;
    }

    let cancelled = false;
    setIsSubmitting(true);
    setError(null);
    setUnsubscribeMessage(null);

    api
      .post<{ ok: boolean; message: string }>("/api/auth/newsletter/unsubscribe", { token: queryToken })
      .then((result) => {
        if (!cancelled) {
          setUnsubscribeMessage(result.message ?? "You are unsubscribed.");
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsSubmitting(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [api, queryToken, screen, setError, setIsSubmitting]);

  return unsubscribeMessage;
}
