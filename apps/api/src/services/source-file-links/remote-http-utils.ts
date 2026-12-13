import { setTimeout as delay } from "node:timers/promises";
import { parseResponsePayload, readSourceErrorMessage } from "../sources/provider-http.js";
import {
  SourceFileLinkProviderError,
  SourceFileLinkRemoteConflictError,
  SourceFileLinkRemoteLockedError,
  SourceFileLinkRemoteMissingError
} from "./provider-errors.js";

const PROVIDER_RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);
const PROVIDER_MAX_ATTEMPTS = 4;
const PROVIDER_RETRY_BASE_DELAY_MS = 1_000;

export interface RemoteFetchResult {
  response: Response;
  payload: unknown;
}

function parseRetryDelayMilliseconds(response: Response, attempt: number, baseDelayMs: number): number {
  const retryAfterValue = response.headers.get("retry-after");
  if (retryAfterValue) {
    const retryAfterSeconds = Number.parseInt(retryAfterValue, 10);
    if (Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0) {
      return retryAfterSeconds * 1_000;
    }

    const retryAfterDate = Date.parse(retryAfterValue);
    if (Number.isFinite(retryAfterDate)) {
      return Math.max(retryAfterDate - Date.now(), 0);
    }
  }

  return baseDelayMs * (2 ** attempt);
}

export async function fetchRemoteWithRetry(input: {
  execute: () => Promise<Response>;
  retryableStatusCodes: ReadonlySet<number>;
  baseDelayMs: number;
  maxAttempts: number;
  unexpectedExitMessage: string;
}): Promise<RemoteFetchResult> {
  for (let attempt = 0; attempt < input.maxAttempts; attempt += 1) {
    const response = await input.execute();
    const payload = await parseResponsePayload(response);

    if (!input.retryableStatusCodes.has(response.status) || attempt === input.maxAttempts - 1) {
      return { response, payload };
    }

    await delay(parseRetryDelayMilliseconds(response, attempt, input.baseDelayMs));
  }

  throw new Error(input.unexpectedExitMessage);
}

/** Runs a cloud drive request, retrying throttling and server errors with backoff that honours Retry-After. */
export function fetchProviderWithRetry(input: {
  providerLabel: string;
  execute: () => Promise<Response>;
  maxAttempts?: number;
}): Promise<RemoteFetchResult> {
  return fetchRemoteWithRetry({
    execute: input.execute,
    retryableStatusCodes: PROVIDER_RETRYABLE_STATUS_CODES,
    baseDelayMs: PROVIDER_RETRY_BASE_DELAY_MS,
    maxAttempts: input.maxAttempts ?? PROVIDER_MAX_ATTEMPTS,
    unexpectedExitMessage: `${input.providerLabel} request retry loop exited unexpectedly.`
  });
}

/**
 * Turns a failed cloud drive response into the live-sync error callers act on: missing, changed,
 * locked (when the provider reports locks), throttled, or a plain provider failure.
 */
export function throwProviderHttpError(
  prefix: string,
  payload: unknown,
  status: number,
  provider: { label: string; lockedMessage?: string }
): never {
  const message = readSourceErrorMessage(payload, status);
  if (status === 404) {
    throw new SourceFileLinkRemoteMissingError(`The remote ${provider.label} file no longer exists.`);
  }
  if (status === 409 || status === 412) {
    throw new SourceFileLinkRemoteConflictError(`The remote ${provider.label} file changed since the last sync.`);
  }
  if (status === 423 && provider.lockedMessage) {
    throw new SourceFileLinkRemoteLockedError(message.toLowerCase().includes("locked") ? message : provider.lockedMessage);
  }
  if (status === 429) {
    throw new SourceFileLinkProviderError(
      `${prefix}: ${provider.label} temporarily throttled this request. Please retry in a moment.`,
      { statusCode: 503, upstreamStatus: status, retryable: true }
    );
  }
  const retryable = PROVIDER_RETRYABLE_STATUS_CODES.has(status);
  throw new SourceFileLinkProviderError(`${prefix}: ${message}`, {
    statusCode: status >= 400 && status < 500 ? status : (retryable ? 502 : 500),
    upstreamStatus: status,
    retryable
  });
}
