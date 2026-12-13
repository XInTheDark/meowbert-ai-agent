import type { StoredSourceTokens } from "./source-types.js";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON body of a response, or `{ error: text }` for a non-JSON body. */
export async function parseResponsePayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json().catch(() => null);
  }
  const text = await response.text().catch(() => "");
  return text ? { error: text } : null;
}

/** The most specific error message in a provider's error body, else the HTTP status. */
export function readSourceErrorMessage(payload: unknown, status: number): string {
  if (isPlainObject(payload)) {
    const topMessage = typeof payload.error_description === "string"
      ? payload.error_description
      : typeof payload.error === "string"
        ? payload.error
        : null;
    const nestedError = payload.error;
    const nestedMessage = isPlainObject(nestedError)
      && typeof nestedError.message === "string"
      && nestedError.message.trim().length > 0
      ? nestedError.message
      : null;
    return nestedMessage ?? topMessage ?? `HTTP ${status}`;
  }
  return `HTTP ${status}`;
}

export async function fetchJsonOrThrow<T>(input: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit;
  errorPrefix: string;
}): Promise<T> {
  const response = await fetch(input.url, {
    method: input.method ?? "GET",
    headers: input.headers,
    body: input.body
  });

  const payload = await parseResponsePayload(response);
  if (!response.ok) {
    throw new Error(`${input.errorPrefix}: ${readSourceErrorMessage(payload, response.status)}`);
  }

  return payload as T;
}

export function buildSourceBearerHeaders(accessToken: string, extra?: Record<string, string>): Record<string, string> {
  return {
    authorization: `Bearer ${accessToken}`,
    ...(extra ?? {})
  };
}

export function buildStoredSourceTokens(input: {
  payload: Record<string, unknown>;
  fallbackRefreshToken?: string | null;
}): StoredSourceTokens {
  const accessToken = typeof input.payload.access_token === "string"
    ? input.payload.access_token
    : typeof input.payload.accessToken === "string"
      ? input.payload.accessToken
      : "";
  if (!accessToken) {
    throw new Error("OAuth token response did not include an access token.");
  }

  const refreshToken = typeof input.payload.refresh_token === "string"
    ? input.payload.refresh_token
    : typeof input.payload.refreshToken === "string"
      ? input.payload.refreshToken
      : (input.fallbackRefreshToken ?? null);
  const expiresIn = typeof input.payload.expires_in === "number"
    ? input.payload.expires_in
    : typeof input.payload.expires_in === "string"
      ? Number.parseInt(input.payload.expires_in, 10)
      : null;
  const expiresAt = typeof expiresIn === "number" && Number.isFinite(expiresIn) && expiresIn > 0
    ? new Date(Date.now() + expiresIn * 1000).toISOString()
    : null;
  const scope = typeof input.payload.scope === "string" ? input.payload.scope : null;
  const tokenType = typeof input.payload.token_type === "string"
    ? input.payload.token_type
    : typeof input.payload.tokenType === "string"
      ? input.payload.tokenType
      : null;

  return {
    accessToken,
    refreshToken,
    expiresAt,
    scope,
    tokenType,
    raw: input.payload
  };
}
