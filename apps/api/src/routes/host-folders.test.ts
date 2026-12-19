import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { taskAttachmentSchema } from "./tasks/shared.js";

const mocks = vi.hoisted(() => ({
  assertEnvironmentMember: vi.fn(),
  listProjectContextHostFolders: vi.fn(),
  upsertProjectContextHostFolder: vi.fn(),
  deleteProjectContextHostFolder: vi.fn()
}));

vi.mock("../services/workspaces/workspace-access.js", () => ({
  assertEnvironmentMember: mocks.assertEnvironmentMember
}));
vi.mock("../services/host-folders/store.js", () => ({
  listProjectContextHostFolders: mocks.listProjectContextHostFolders,
  upsertProjectContextHostFolder: mocks.upsertProjectContextHostFolder,
  deleteProjectContextHostFolder: mocks.deleteProjectContextHostFolder
}));

import { registerHostFolderRoutes } from "./host-folders.js";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const DEVICE_ID = "22222222-2222-4222-8222-222222222222";
const GRANT_ID = "33333333-3333-4333-8333-333333333333";
const LINK_ID = "44444444-4444-4444-8444-444444444444";

describe("host-folder routes and attachment schema", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    app.decorate("authenticate", async (request) => {
      request.user = { id: "user-1", email: "user@example.com", isSuperAdmin: false } as never;
    });
    registerHostFolderRoutes(app);
    await app.ready();
    mocks.assertEnvironmentMember.mockResolvedValue({ workspaceId: "ws-1", role: "owner" });
  });

  afterEach(async () => {
    await app.close();
  });

  it("lists, creates, and unlinks project context host folders", async () => {
    const link = {
      id: LINK_ID,
      workspaceId: "ws-1",
      environmentId: PROJECT_ID,
      taskId: null,
      deviceId: DEVICE_ID,
      deviceName: "MacBook",
      grantId: GRANT_ID,
      name: "app",
      hostPath: "/Users/jerry/Code/app",
      createdAt: "2026-12-19T00:00:00.000Z"
    };
    mocks.listProjectContextHostFolders.mockResolvedValue([link]);
    mocks.upsertProjectContextHostFolder.mockResolvedValue(link);
    mocks.deleteProjectContextHostFolder.mockResolvedValue(true);

    const listRes = await app.inject({ method: "GET", url: `/api/projects/${PROJECT_ID}/host-folders` });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toEqual({ items: [link] });

    const postRes = await app.inject({
      method: "POST",
      url: `/api/projects/${PROJECT_ID}/host-folders`,
      payload: { deviceId: DEVICE_ID, grantId: GRANT_ID, name: "app", hostPath: "/Users/jerry/Code/app" }
    });
    expect(postRes.statusCode).toBe(201);
    expect(postRes.json()).toEqual({ item: link });

    const delRes = await app.inject({ method: "DELETE", url: `/api/projects/${PROJECT_ID}/host-folders/${LINK_ID}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ ok: true });
  });

  it("validates host_folder attachments while keeping file/directory attachments relative", () => {
    expect(taskAttachmentSchema.safeParse({
      kind: "host_folder",
      label: "app",
      content: "/Users/jerry/Code/app",
      deviceId: DEVICE_ID,
      grantId: GRANT_ID
    }).success).toBe(true);

    expect(taskAttachmentSchema.safeParse({
      kind: "host_folder",
      label: "app",
      content: "relative/app",
      deviceId: DEVICE_ID,
      grantId: GRANT_ID
    }).success).toBe(false);

    expect(taskAttachmentSchema.safeParse({
      kind: "host_folder",
      label: "app",
      content: "/Users/jerry/Code/app"
    }).success).toBe(false);

    expect(taskAttachmentSchema.safeParse({
      kind: "file",
      label: "etc",
      content: "/etc/passwd"
    }).success).toBe(false);
  });
});
