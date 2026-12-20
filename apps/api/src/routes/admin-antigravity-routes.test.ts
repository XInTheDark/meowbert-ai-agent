import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/admin/admin-settings.js", () => ({ assertSuperAdmin: vi.fn() }));
vi.mock("../services/admin/antigravity-cache-lifetime.js", () => ({ getAntigravityCacheLifetimeReport: vi.fn() }));
vi.mock("../services/admin/antigravity-credentials.js", () => ({}));
vi.mock("../services/admin/antigravity-login.js", () => ({}));
vi.mock("../services/admin/antigravity-probe.js", () => ({}));
vi.mock("../services/admin/antigravity-rotation.js", () => ({}));
import { assertSuperAdmin } from "../services/admin/admin-settings.js";
import { getAntigravityCacheLifetimeReport } from "../services/admin/antigravity-cache-lifetime.js";
import { registerAdminAntigravityRoutes } from "./admin-antigravity-routes.js";

const url = "/api/admin/antigravity/cache-lifetime";
const headers = { authorization: "Bearer admin" };
let app: ReturnType<typeof Fastify>;

beforeEach(() => {
  vi.resetAllMocks();
  app = Fastify();
  app.decorate("authenticate", async (request) => {
    if (request.headers.authorization !== headers.authorization) throw Object.assign(new Error("Unauthorized"), { statusCode: 401 });
    request.user = { id: "admin", email: "admin@example.com" };
  });
  registerAdminAntigravityRoutes(app);
});
afterEach(async () => { await app.close(); });

describe("admin Antigravity cache lifetime route", () => {
  it("is restricted to authenticated super admins", async () => {
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    vi.mocked(assertSuperAdmin).mockRejectedValue(Object.assign(new Error("Forbidden"), { statusCode: 403 }));
    expect((await app.inject({ method: "GET", url, headers })).statusCode).toBe(403);
    expect(getAntigravityCacheLifetimeReport).not.toHaveBeenCalled();
  });

  it("returns the report for the requested window and filters", async () => {
    const report = { days: 1, models: [], unmatchedRequests: 0 };
    vi.mocked(getAntigravityCacheLifetimeReport).mockResolvedValue(report);

    const response = await app.inject({ method: "GET", url: `${url}?days=1&hourFrom=6&hourTo=12&timeZone=Europe/Berlin`, headers });

    expect(response.json()).toEqual(report);
    expect(getAntigravityCacheLifetimeReport).toHaveBeenCalledWith({ days: 1, hourFrom: 6, hourTo: 12, timeZone: "Europe/Berlin" });
  });
});
