import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { taskAttachmentSchema } from "./tasks/shared.js";

const mocks = vi.hoisted(() => ({
  assertEnvironmentMember: vi.fn(),
  assertWorkspaceMember: vi.fn(),
  assertOwnedActiveDevice: vi.fn(),
  createEnvironment: vi.fn(),
  listProjectContextHostFolders: vi.fn(),
  listWorkspaceContextHostFolders: vi.fn(),
  findActiveWorkspaceContextHostFolder: vi.fn(),
  upsertProjectContextHostFolder: vi.fn(),
  moveProjectContextHostFolder: vi.fn(),
  deleteProjectContextHostFolder: vi.fn()
}));

vi.mock("../services/workspaces/workspace-access.js", () => ({
  assertEnvironmentMember: mocks.assertEnvironmentMember,
  assertWorkspaceMember: mocks.assertWorkspaceMember
}));
vi.mock("../services/environments/environment-creation.js", () => ({
  createEnvironment: mocks.createEnvironment
}));
vi.mock("../services/host-folders/store.js", () => ({
  assertOwnedActiveDevice: mocks.assertOwnedActiveDevice,
  listProjectContextHostFolders: mocks.listProjectContextHostFolders,
  listWorkspaceContextHostFolders: mocks.listWorkspaceContextHostFolders,
  findActiveWorkspaceContextHostFolder: mocks.findActiveWorkspaceContextHostFolder,
  upsertProjectContextHostFolder: mocks.upsertProjectContextHostFolder,
  moveProjectContextHostFolder: mocks.moveProjectContextHostFolder,
  deleteProjectContextHostFolder: mocks.deleteProjectContextHostFolder
}));

import { registerHostFolderRoutes } from "./host-folders.js";

const WORKSPACE_ID = "00000000-0000-4000-8000-000000000000";
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const TARGET_PROJECT_ID = "55555555-5555-4555-8555-555555555555";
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
    mocks.assertEnvironmentMember.mockResolvedValue({ workspaceId: WORKSPACE_ID, role: "owner" });
    mocks.assertWorkspaceMember.mockResolvedValue({ workspaceId: WORKSPACE_ID, role: "owner" });
    mocks.assertOwnedActiveDevice.mockResolvedValue({ id: DEVICE_ID, name: "MacBook" });
  });

  afterEach(async () => {
    await app.close();
  });

  it("lists, creates, moves, and unlinks project context host folders", async () => {
    const link = {
      id: LINK_ID,
      workspaceId: WORKSPACE_ID,
      environmentId: PROJECT_ID,
      taskId: null,
      deviceId: DEVICE_ID,
      deviceName: "MacBook",
      grantId: GRANT_ID,
      name: "app",
      hostPath: "/Users/jerry/Code/app",
      createdAt: "2026-12-19T00:00:00.000Z"
    };
    const movedLink = { ...link, environmentId: TARGET_PROJECT_ID };
    mocks.listWorkspaceContextHostFolders.mockResolvedValue([link]);
    mocks.listProjectContextHostFolders.mockResolvedValue([link]);
    mocks.upsertProjectContextHostFolder.mockResolvedValue(link);
    mocks.moveProjectContextHostFolder.mockResolvedValue(movedLink);
    mocks.deleteProjectContextHostFolder.mockResolvedValue(true);

    const wsListRes = await app.inject({ method: "GET", url: `/api/workspaces/${WORKSPACE_ID}/host-folders` });
    expect(wsListRes.statusCode).toBe(200);
    expect(wsListRes.json()).toEqual({ items: [link] });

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

    const moveRes = await app.inject({
      method: "PATCH",
      url: `/api/projects/${PROJECT_ID}/host-folders/${LINK_ID}`,
      payload: { targetProjectId: TARGET_PROJECT_ID }
    });
    expect(moveRes.statusCode).toBe(200);
    expect(moveRes.json()).toEqual({ item: movedLink });

    const delRes = await app.inject({ method: "DELETE", url: `/api/projects/${PROJECT_ID}/host-folders/${LINK_ID}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json()).toEqual({ ok: true });
  });

  it("opens an existing project when a directory is already linked, or creates one for a new directory", async () => {
    const existingLink = {
      id: LINK_ID,
      workspaceId: WORKSPACE_ID,
      environmentId: PROJECT_ID,
      taskId: null,
      deviceId: DEVICE_ID,
      deviceName: "MacBook",
      grantId: GRANT_ID,
      name: "app",
      hostPath: "/Users/jerry/Code/app",
      createdAt: "2026-12-19T00:00:00.000Z"
    };
    mocks.findActiveWorkspaceContextHostFolder.mockResolvedValueOnce({ link: existingLink, projectName: "App Project" });
    mocks.upsertProjectContextHostFolder.mockResolvedValueOnce(existingLink);

    const openExisting = await app.inject({
      method: "POST",
      url: `/api/workspaces/${WORKSPACE_ID}/host-folders/open`,
      payload: { deviceId: DEVICE_ID, grantId: GRANT_ID, name: "app", hostPath: "/Users/jerry/Code/app" }
    });
    expect(openExisting.statusCode).toBe(200);
    expect(openExisting.json()).toEqual({
      created: false,
      project: { id: PROJECT_ID, name: "App Project" },
      hostFolder: existingLink
    });
    expect(mocks.createEnvironment).not.toHaveBeenCalled();

    const newLink = { ...existingLink, environmentId: TARGET_PROJECT_ID, name: "new-repo", hostPath: "/Users/jerry/Code/new-repo" };
    mocks.findActiveWorkspaceContextHostFolder.mockResolvedValueOnce(null);
    mocks.createEnvironment.mockResolvedValueOnce({ id: TARGET_PROJECT_ID, name: "new-repo", rootPath: "" });
    mocks.upsertProjectContextHostFolder.mockResolvedValueOnce(newLink);

    const openNew = await app.inject({
      method: "POST",
      url: `/api/workspaces/${WORKSPACE_ID}/host-folders/open`,
      payload: { deviceId: DEVICE_ID, grantId: GRANT_ID, name: "new-repo", hostPath: "/Users/jerry/Code/new-repo" }
    });
    expect(openNew.statusCode).toBe(201);
    expect(openNew.json()).toEqual({
      created: true,
      project: { id: TARGET_PROJECT_ID, name: "new-repo" },
      hostFolder: newLink
    });
    expect(mocks.createEnvironment).toHaveBeenCalledWith({
      workspaceId: WORKSPACE_ID,
      name: "new-repo",
      createdByUserId: "user-1"
    });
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
