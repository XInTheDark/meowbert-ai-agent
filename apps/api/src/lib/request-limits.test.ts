import jwt from "@fastify/jwt";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ANONYMOUS_REQUESTS_PER_MINUTE, registerRequestLimits, TRUSTED_PROXIES } from "./request-limits";

let app: ReturnType<typeof Fastify>;

beforeEach(async () => {
  app = Fastify({ trustProxy: TRUSTED_PROXIES });
  await app.register(jwt, { secret: "test-secret" });
  await registerRequestLimits(app);
  app.get("/api/page", async () => ({ ok: true }));
  app.get("/api/internal/sources/search", async () => ({ ok: true }));
  app.post("/api/auth/login", { config: { rateLimit: { max: 2, timeWindow: "1 minute" } } }, async () => ({ ok: true }));
  await app.ready();
});

afterEach(async () => app.close());

async function statuses(count: number, request: Parameters<typeof app.inject>[0]): Promise<Set<number>> {
  const seen = new Set<number>();
  for (let index = 0; index < count; index += 1) seen.add((await app.inject(request)).statusCode);
  return seen;
}

describe("request limits", () => {
  it("lets a signed-in user open many pages in a minute", async () => {
    const authorization = `Bearer ${app.jwt.sign({ id: "user-1", email: "a@example.com" })}`;
    const seen = await statuses(ANONYMOUS_REQUESTS_PER_MINUTE + 1, { method: "GET", url: "/api/page", headers: { authorization } });
    expect(seen).toEqual(new Set([200]));
  });

  it("limits anonymous callers but never the worker's internal calls", async () => {
    const anonymous = await statuses(ANONYMOUS_REQUESTS_PER_MINUTE + 1, { method: "GET", url: "/api/page" });
    expect(anonymous).toEqual(new Set([200, 429]));
    const worker = await statuses(ANONYMOUS_REQUESTS_PER_MINUTE + 1, { method: "GET", url: "/api/internal/sources/search" });
    expect(worker).toEqual(new Set([200]));
  });

  it("keeps the login limit when a public caller forges forwarded addresses", async () => {
    const responses = [];
    for (let index = 0; index < 4; index += 1) {
      responses.push((await app.inject({
        method: "POST",
        url: "/api/auth/login",
        remoteAddress: "203.0.113.9",
        headers: { "x-forwarded-for": `198.51.100.${index}` }
      })).statusCode);
    }
    expect(responses).toEqual([200, 200, 429, 429]);
  });

  it("separates clients behind a proxy on the private network", async () => {
    const login = (client: string) => app.inject({
      method: "POST",
      url: "/api/auth/login",
      remoteAddress: "172.18.0.4",
      headers: { "x-forwarded-for": client }
    });
    await login("198.51.100.1");
    await login("198.51.100.1");
    expect((await login("198.51.100.1")).statusCode).toBe(429);
    expect((await login("198.51.100.2")).statusCode).toBe(200);
  });
});
