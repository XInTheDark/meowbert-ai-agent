import { packvcsConfigCipher } from "@meowbert/shared/packvcs-crypto";
import Fastify, { type FastifyRequest } from "fastify";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/config.js", () => ({ secrets: { jwtSecret: "test-secret" } }));
vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));
vi.mock("../../services/workspaces/workspace-access.js", () => ({
  assertWorkspaceMember: vi.fn(async () => {}),
  assertWorkspaceOwner: vi.fn(async () => {})
}));
vi.mock("./shared.js", async () => {
  const { z } = await import("zod");
  return { isWorkspaceOwner: vi.fn(async () => true), workspaceParamsSchema: z.object({ wsId: z.string().uuid() }) };
});

import { query } from "../../lib/db.js";
import { assertWorkspaceOwner } from "../../services/workspaces/workspace-access.js";
import { registerWorkspacePackvcsRoutes } from "./packvcs-routes.js";

const WORKSPACE = "326522d1-67cc-4475-92ce-a85b18556261";
const SOURCE = "9b2f0a51-2f53-4d0b-8d0e-6c1f2a7f4b11";
const stored = packvcsConfigCipher.encrypt("[gdrive]\ntoken = very-secret\n", "test-secret");
const row = { rclone_config_encrypted: stored, repositories: null, installation_id: "meowbert-aaaaaaaaaaaa", updated_at: new Date() };
const writes: unknown[][] = [];
let rows: Record<string, typeof row>;

async function createApp() {
  const app = Fastify();
  app.decorate("authenticate", async (request: FastifyRequest) => {
    request.user = { id: "user", email: "user@example.com" };
  });
  await registerWorkspacePackvcsRoutes(app);
  return app;
}

beforeEach(() => {
  writes.length = 0;
  rows = {};
  vi.mocked(assertWorkspaceOwner).mockReset().mockResolvedValue(undefined);
  vi.mocked(query).mockReset().mockImplementation((async (sql: string, values: unknown[]) => {
    if (sql.includes("INSERT INTO")) { writes.push(values); return { rows: [] }; }
    if (sql.includes("JOIN workspaces")) return { rows: [] };
    const found = rows[values[0] as string];
    return { rows: found ? [found] : [] };
  }) as never);
});

describe("workspace packvcs routes", () => {
  it("describes the setup without ever returning the config", async () => {
    rows[WORKSPACE] = row;
    const response = await (await createApp()).inject({ method: "GET", url: `/api/workspaces/${WORKSPACE}/packvcs` });
    expect(response.json().settings).toMatchObject({ configured: true, remotes: ["gdrive"], installationId: row.installation_id });
    expect(response.body).not.toContain("very-secret");
    expect(response.body).not.toContain(stored);
  });

  it("stores a pasted config encrypted", async () => {
    const response = await (await createApp()).inject({
      method: "PUT", url: `/api/workspaces/${WORKSPACE}/packvcs`,
      payload: { rcloneConfig: "[gdrive]\ntoken = pasted-secret\n", repositories: "rclone://gdrive:repos" }
    });
    expect(response.statusCode).toBe(200);
    expect(String(writes[0][1])).not.toContain("pasted-secret");
    expect(packvcsConfigCipher.decrypt(String(writes[0][1]), "test-secret")).toContain("pasted-secret");
    expect(writes[0][2]).toBe("rclone://gdrive:repos");
  });

  it("explains an unusable config and saves nothing", async () => {
    const response = await (await createApp()).inject({
      method: "PUT", url: `/api/workspaces/${WORKSPACE}/packvcs`, payload: { rcloneConfig: "not a config", repositories: null }
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error).toContain("no remotes");
    expect(writes).toHaveLength(0);
  });

  it("copies another workspace's setup only for someone who owns both", async () => {
    rows[SOURCE] = { ...row, installation_id: "meowbert-bbbbbbbbbbbb" };
    const app = await createApp();
    const copy = () => app.inject({ method: "POST", url: `/api/workspaces/${WORKSPACE}/packvcs/copy`, payload: { sourceWorkspaceId: SOURCE } });
    vi.mocked(assertWorkspaceOwner).mockImplementation(async (workspaceId) => {
      if (workspaceId === SOURCE) throw new Error("Workspace access denied");
    });
    expect((await copy()).statusCode).not.toBe(200);
    expect(writes).toHaveLength(0);

    vi.mocked(assertWorkspaceOwner).mockResolvedValue(undefined);
    expect((await copy()).statusCode).toBe(200);
    expect(writes[0][0]).toBe(WORKSPACE);
    expect(writes[0][1]).toBe(stored);
    // The target never takes over the source's installation id.
    expect(writes[0][3]).not.toBe("meowbert-bbbbbbbbbbbb");
  });
});
