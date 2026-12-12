import { describe, expect, it, vi } from "vitest";

vi.mock("../../lib/config.js", () => ({ config: { storage: { backends: [], defaultWorkspaceBackendId: "drive" } } }));
vi.mock("../../lib/db.js", () => ({ query: vi.fn() }));

import { resolveStorageSearchFolder } from "./task-storage-folder-search.js";

const roots = {
  backend: { id: "drive", type: "mounted" as const, mountPath: "/app/runtime/storage/drive", rcloneRemote: "gdrive:meowbert-data" },
  workspaceRoot: "/app/runtime/storage/drive/workspaces/ws-1/root",
  projectRoot: "/app/runtime/storage/drive/environments/ws-1/env-1/root"
};

describe("resolveStorageSearchFolder", () => {
  it("maps a project folder to its path inside the Drive remote", () => {
    expect(resolveStorageSearchFolder(roots, "meowbert-data", `${roots.projectRoot}/tasks/t-1/notes`)).toEqual({
      folder: `${roots.projectRoot}/tasks/t-1/notes`,
      remoteFolder: "meowbert-data/environments/ws-1/env-1/root/tasks/t-1/notes"
    });
  });

  it("maps the workspace root when the remote has no folder of its own", () => {
    expect(resolveStorageSearchFolder(roots, "", roots.workspaceRoot).remoteFolder).toBe("workspaces/ws-1/root");
  });

  it("refuses another workspace's folder, including one reached with ..", () => {
    expect(() => resolveStorageSearchFolder(roots, "meowbert-data", "/app/runtime/storage/drive/workspaces/ws-2/root")).toThrow("workspace or project");
    expect(() => resolveStorageSearchFolder(roots, "meowbert-data", `${roots.workspaceRoot}/../../ws-2/root`)).toThrow("workspace or project");
  });

  it("refuses a relative path", () => {
    expect(() => resolveStorageSearchFolder(roots, "meowbert-data", "tasks/t-1")).toThrow("full path");
  });

  it("refuses a folder that is in the workspace but not on the storage mount", () => {
    const offMount = { ...roots, workspaceRoot: "/srv/elsewhere/ws-1" };
    expect(() => resolveStorageSearchFolder(offMount, "meowbert-data", "/srv/elsewhere/ws-1/docs")).toThrow("Google Drive storage");
  });
});
