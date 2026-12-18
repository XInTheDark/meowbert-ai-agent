import type { JSX } from "react";
import { Navigate, useLocation } from "react-router-dom";

interface SignInReturnState {
  returnTo: string;
}

/** Only a page inside this app, and never the sign-in page itself. */
function readReturnTo(state: unknown): string | null {
  const returnTo = (state as Partial<SignInReturnState> | null)?.returnTo;
  if (typeof returnTo !== "string" || !returnTo.startsWith("/") || returnTo.startsWith("//")) return null;
  return returnTo === "/auth" || returnTo.startsWith("/auth?") ? null : returnTo;
}

/** Sends a signed-out visitor to the sign-in page, remembering the page they were on. */
export function SignInRedirect() {
  const location = useLocation();
  const state: SignInReturnState = { returnTo: `${location.pathname}${location.search}${location.hash}` };
  return <Navigate to="/auth" replace state={state} />;
}

/** After sign-in: back to the remembered page, or home when there is none. */
export function SignedInRedirect(props: { home: JSX.Element }) {
  const returnTo = readReturnTo(useLocation().state);
  return returnTo ? <Navigate to={returnTo} replace /> : props.home;
}
