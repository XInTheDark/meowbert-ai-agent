import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { openReadablePathWithinRoots } from "@meowbert/shared/server-security";
import { describe, expect, it } from "vitest";
import { resolveToolReadableRoots } from "./readable-roots.js";

describe("resolveToolReadableRoots", () => {
  it("adds native Drive folder mounts without admitting relative or non-folder link paths", () => {
    const roots = resolveToolReadableRoots({ taskDir: "/task", taskScratchDir: "/scratch", envRoot: "/project", workspaceRoot: "/workspace",
      liveSyncFiles: [
        { provider: "google-drive", linkKind: "folder", taskRelativePath: "/owned/mount" },
        { provider: "google-drive", linkKind: "folder", taskRelativePath: "context/Drive" },
        { provider: "onedrive", linkKind: "folder", taskRelativePath: "/not-a-native-mount" }
      ] });
    expect(roots).toEqual(["/task", "/scratch", "/project", "/workspace", "/owned/mount"]);
  });
  it("adds mounted host folders and excludes skipped or non-absolute entries", () => {
    const roots = resolveToolReadableRoots({
      taskDir: "/task",
      taskScratchDir: "/scratch",
      envRoot: "/project",
      workspaceRoot: "/workspace",
      hostFolders: [
        { id: "1", scope: "context", deviceId: "d1", deviceName: "Mac", grantId: "g1", name: "repo", hostPath: "/Users/jerry/repo", status: "mounted", mountedPath: "/Users/jerry/repo" },
        { id: "2", scope: "context", deviceId: "d2", deviceName: "Other", grantId: "g2", name: "other", hostPath: "/Users/other/repo", status: "skipped_other_device" },
        { id: "3", scope: "task", deviceId: "d1", deviceName: "Mac", grantId: "g3", name: "rel", hostPath: "relative/path", status: "mounted" }
      ]
    });
    expect(roots).toEqual(["/task", "/scratch", "/project", "/workspace", "/Users/jerry/repo"]);
  });
  it("reads workspace task-run files outside the current project but rejects other workspaces", async () => {
    const storage = await fs.mkdtemp(path.join(os.tmpdir(), "viewer-roots-"));
    try {
      const workspaceRoot = path.join(storage, "onedrive-main/workspaces/workspace-1/root");
      const envRoot = path.join(storage, "projects/project-1/root");
      const taskDir = path.join(envRoot, ".meowbert/task-runs/current-task");
      const imagePath = path.join(workspaceRoot, ".meowbert/task-runs/previous-task/pages/page-10.jpg");
      const outside = path.join(storage, "onedrive-main/workspaces/workspace-2/root/private.jpg");
      await fs.mkdir(taskDir, { recursive: true });
      await fs.mkdir(path.dirname(imagePath), { recursive: true });
      await fs.mkdir(path.dirname(outside), { recursive: true });
      await fs.writeFile(imagePath, "image bytes");
      await fs.writeFile(outside, "private");
      const taskScratchDir = path.join(storage, "task-scratch/workspace-1/current-task");
      const roots = resolveToolReadableRoots({ taskDir, taskScratchDir, envRoot, workspaceRoot });
      const opened = await openReadablePathWithinRoots(roots, imagePath);
      try {
        expect(await opened.fileHandle.readFile("utf8")).toBe("image bytes");
      } finally {
        await opened.fileHandle.close();
      }
      await expect(openReadablePathWithinRoots(roots, outside)).rejects.toThrow("outside allowed roots");
      const escaped = path.join(workspaceRoot, "escaped.jpg");
      await fs.symlink(outside, escaped);
      await expect(openReadablePathWithinRoots(roots, escaped)).rejects.toThrow("outside allowed roots");
    } finally {
      await fs.rm(storage, { recursive: true, force: true });
    }
  });

  it("tries the workflow task dir before the worker task dir", () => {
    expect(resolveToolReadableRoots({
      taskDir: "/tmp/env/.meowbert/task-runs/worker-1",
      taskScratchDir: "/tmp/task-scratch/workspace-1/worker-1",
      envRoot: "/tmp/env",
      workspaceRoot: "/tmp/workspace",
      workflowContext: {
        workflowTaskDir: "/tmp/env/.meowbert/task-runs/swarm-main"
      }
    })).toEqual([
      "/tmp/env/.meowbert/task-runs/swarm-main",
      "/tmp/env/.meowbert/task-runs/worker-1",
      "/tmp/task-scratch/workspace-1/worker-1",
      "/tmp/env",
      "/tmp/workspace"
    ]);
  });
});
