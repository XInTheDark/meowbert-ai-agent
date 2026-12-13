// Sessions last 30 days from sign-in or the last renewal, so renewing every few days keeps
// anyone who opens the app now and then signed in.
const RENEW_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

function sessionTokenIssuedAtMs(token: string): number | null {
  try {
    const payload = token.split(".")[1] ?? "";
    const claims = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))) as { iat?: unknown };
    return typeof claims.iat === "number" && Number.isFinite(claims.iat) ? claims.iat * 1000 : null;
  } catch {
    return null;
  }
}

/** Whether a session token is old enough to swap for a fresh one. Unreadable tokens are left alone. */
export function isSessionRenewalDue(token: string, nowMs: number): boolean {
  const issuedAtMs = sessionTokenIssuedAtMs(token);
  return issuedAtMs !== null && nowMs - issuedAtMs >= RENEW_AFTER_MS;
}
