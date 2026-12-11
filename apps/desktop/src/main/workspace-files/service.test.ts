import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ bootstrap: vi.fn(), request: vi.fn() }));
vi.mock("../state", () => ({ readBootstrapData: state.bootstrap }));
vi.mock("../executor/device-api", () => ({ createDeviceApi: () => ({ request: state.request }) }));
import { initializeDeviceWorkspace, resolveDevicePath, verifyDeviceWorkspace } from "./roots";
import { requestDeviceWorkspaceFiles } from "./service";

const workspaceId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const taskId = "33333333-3333-4333-8333-333333333333";
let root: string;
beforeEach(async () => {
  vi.resetAllMocks();
  root = await fs.mkdtemp(path.join(os.tmpdir(), "device-workspace-"));
  await initializeDeviceWorkspace(root, workspaceId);
  state.bootstrap.mockResolvedValue({ token: "session", localExecutionSettings: {
    serverBaseUrl: "https://server.test", deviceId: "device", workspaceRoots: { [workspaceId]: root }
  } });
  state.request.mockImplementation(async (url: string) => url.startsWith("/api/workspace-files/location") ? {
    workspaceId, fileHost: { kind: "device", deviceId: "device" }, deviceName: "My computer",
    projectId, taskRootPath: null, memoryEnabled: true
  } : url.endsWith("/live-drive-folders") ? { folders: [] } : { ok: true });
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

it.each(["projects", "environments"])("uploads, browses, previews and deletes device task inputs through /api/%s", async (entity) => {
  const inputPath = ".meowbert/task-runs/" + taskId + "/inputs";
  const base = "/api/" + entity + "/" + projectId + "/files";
  await requestDeviceWorkspaceFiles({ method: "POST", path: base + "/upload?path=" + inputPath,
    file: { name: "input.txt", dataBase64: Buffer.from("device input").toString("base64"), type: "text/plain" } });
  expect(state.request).toHaveBeenCalledWith("/api/projects/" + projectId + "/device-inputs", "POST", expect.objectContaining({
    relativePath: inputPath + "/input.txt", sizeBytes: 12, sha256: expect.stringMatching(/^[a-f0-9]{64}$/)
  }));
  expect(JSON.stringify(state.request.mock.calls)).not.toContain("device input");
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: base + "?path=" + inputPath })).toMatchObject({
    items: [expect.objectContaining({ name: "input.txt", kind: "file" })]
  });
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: base + "/content?path=" + inputPath + "/input.txt" })).toMatchObject({ text: "device input" });
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: base + "/download?path=" + inputPath + "/input.txt" })).toEqual({ dataBase64: Buffer.from("device input").toString("base64") });
  expect(await requestDeviceWorkspaceFiles({ method: "POST", path: base + "/delete", body: { paths: [inputPath + "/input.txt"] } })).toMatchObject({
    deletedCount: 1, deletedPaths: [inputPath + "/input.txt"]
  });
  await expect(fs.stat(path.join(root, "projects", projectId, inputPath, "input.txt"))).rejects.toMatchObject({ code: "ENOENT" });
  expect(state.request).toHaveBeenCalledWith("/api/projects/" + projectId + "/device-inputs/delete", "POST", {
    deviceId: "device", paths: [inputPath + "/input.txt"]
  });
});

it("keeps Project Context and memory local", async () => {
  await requestDeviceWorkspaceFiles({ method: "POST", path: "/api/projects/" + projectId + "/files/text?path=context",
    body: { name: "notes.md", content: "Project context" } });
  expect(await fs.readFile(path.join(root, "projects", projectId, "context/notes.md"), "utf8")).toBe("Project context");
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: "/api/workspaces/" + workspaceId + "/memory?projectId=" + projectId })).toMatchObject({
    enabled: true, suggestedActionsEnabled: false, workspace: { path: expect.stringContaining(root) }, project: { path: expect.stringContaining(projectId) }
  });
});

it("requires the workspace marker and rejects traversal and escaping symlinks", async () => {
  await expect(verifyDeviceWorkspace(root, projectId)).rejects.toThrow("different workspace");
  await expect(resolveDevicePath(root, "../outside")).rejects.toThrow("escapes");
  await fs.symlink(os.tmpdir(), path.join(root, "outside"));
  await expect(resolveDevicePath(root, "outside/input.txt")).rejects.toThrow("symlink");
  await expect(requestDeviceWorkspaceFiles({ method: "POST", path: "/api/workspaces/" + workspaceId + "/files/delete",
    body: { paths: [""] } })).rejects.toThrow("root");
});

it("refuses files owned by a different device", async () => {
  state.bootstrap.mockResolvedValue({ token: "session", localExecutionSettings: { serverBaseUrl: "https://server.test", deviceId: "other" } });
  await expect(requestDeviceWorkspaceFiles({ method: "GET", path: "/api/projects/" + projectId + "/files" })).rejects.toThrow("My computer");
});

it("shows metadata-only Drive folders, rejects writes inside them, and unlinks before deleting a parent", async () => {
  const original = state.request.getMockImplementation()!;
  state.request.mockImplementation(async (url: string, ...args: unknown[]) => url.endsWith("/live-drive-folders") ? { folders: [
    { id: "link", localRelativePath: "context/references/Drive", remoteName: "Drive", remoteWebUrl: "https://drive.google.com/fixture" }
  ] } : original(url, ...args));
  const base = "/api/projects/" + projectId + "/files";
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: base + "?path=context" })).toMatchObject({
    items: [expect.objectContaining({ name: "references", kind: "directory" })]
  });
  expect(await requestDeviceWorkspaceFiles({ method: "GET", path: base + "?path=context/references" })).toMatchObject({
    items: [expect.objectContaining({ name: "Drive", liveSync: expect.objectContaining({ id: "link" }) })]
  });
  await expect(requestDeviceWorkspaceFiles({ method: "POST", path: base + "/text?path=context/references/Drive",
    body: { name: "not-local.txt", content: "should never be written" } })).rejects.toThrow("mounted only");
  expect(await requestDeviceWorkspaceFiles({ method: "POST", path: base + "/delete", body: { paths: ["context/references"] } })).toMatchObject({
    deletedPaths: ["context/references"]
  });
  expect(state.request).toHaveBeenCalledWith("/api/projects/" + projectId + "/live-drive-folders/unlink", "POST", { paths: ["context/references/Drive"] });
  await expect(fs.stat(path.join(root, "projects", projectId, "context/references/Drive"))).rejects.toMatchObject({ code: "ENOENT" });
});

it("lists, reads and saves Memory files on the device", async () => {
  const base = "/api/workspaces/" + workspaceId + "/memory/files";
  const listed = await requestDeviceWorkspaceFiles({ method: "GET", path: base + "?projectId=" + projectId }) as { files: Array<{ path: string }> };
  expect(listed.files.map((file) => file.path)).toEqual(["MEMORY.md"]);
  const { file } = await requestDeviceWorkspaceFiles({ method: "GET", path: base + "/content?projectId=" + projectId + "&path=MEMORY.md" }) as { file: { hash: string } };
  await requestDeviceWorkspaceFiles({ method: "PUT", path: base + "/content", body: { projectId, path: "MEMORY.md", content: "edited", baseHash: file.hash } });
  expect(await fs.readFile(path.join(root, ".memory", "projects", projectId, "MEMORY.md"), "utf8")).toBe("edited");
});
