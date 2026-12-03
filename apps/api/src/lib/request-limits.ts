import type { FastifyInstance, FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { SessionTokenPayload } from "../services/auth/session-tokens.js";

// Opening one task costs about 25 requests, and a few open tabs poll on top of that.
export const SIGNED_IN_REQUESTS_PER_MINUTE = 1_200;
// Ticketed files and canvas assets carry no session, so they count against the client address.
export const ANONYMOUS_REQUESTS_PER_MINUTE = 600;

// Only a proxy on the same machine or private network may name the client address. Trusting any
// caller's X-Forwarded-For would let it pick a new address per request and dodge every limit.
export const TRUSTED_PROXIES = "loopback, linklocal, uniquelocal";

const USER_KEY_PREFIX = "user:";

async function requestLimitKey(request: FastifyRequest): Promise<string> {
  try {
    const payload = await request.jwtVerify<SessionTokenPayload>();
    if (typeof payload.id === "string" && payload.id.length > 0) {
      return USER_KEY_PREFIX + payload.id;
    }
  } catch {
    // Invalid or absent auth falls back to the client address.
  }
  return `ip:${request.ip}`;
}

// The worker calls these for every user's tasks from one address, each with a scoped ticket.
function isWorkerRequest(request: FastifyRequest): boolean {
  return request.routeOptions.url?.startsWith("/api/internal/") ?? false;
}

export async function registerRequestLimits(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    timeWindow: "1 minute",
    keyGenerator: requestLimitKey,
    allowList: isWorkerRequest,
    max: (_request, key) => String(key).startsWith(USER_KEY_PREFIX)
      ? SIGNED_IN_REQUESTS_PER_MINUTE
      : ANONYMOUS_REQUESTS_PER_MINUTE
  });
}
