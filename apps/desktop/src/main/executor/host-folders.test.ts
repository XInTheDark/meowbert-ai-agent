import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RunHostFolder } from "@meowbert/shared";
import type { RunBootstrap } from "@meowbert/run-executor/agent/ports/run-bootstrap";
import type { DesktopLocalExecutorOptions } from "./local-executor";
import { StorageNotReadyError } from "../storage/storage-not-ready";
import { prepareRunHostFolders, verifySandboxHostFolders } from "./host-folders";

let tmpDir = "";
let realFolder = "";
let realFile = "";

beforeAll(async () => {
  tmpDir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-host-folders-")));
  realFolder = path.join(tmpDir, "my-repo");
  realFile = path.join(tmpDir, "plain.txt");
  await fs.mkdir(realFolder, { recursive: true });
  await fs.writeFile(realFile, "hello");
});

afterAll(async () => {
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

function makeFolder(overrides: Partial<RunHostFolder> = {}): RunHostFolder {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    scope: "context",
    deviceId: "device-1",
    deviceName: "MacBook",
    grantId: "22222222-2222-4222-8222-222222222222",
    name: "my-repo",
    hostPath: realFolder,
    ...overrides
  };
}

function makeOptions(grants: Record<string, string>): DesktopLocalExecutorOptions {
  return {
    deviceId: "device-1",
    getHostFolderGrants: async () => grants
  } as unknown as DesktopLocalExecutorOptions;
}

describe("prepareRunHostFolders", () => {
  it("mounts authorized local folders and marks folders from other devices as skipped", async () => {
    const localFolder = makeFolder();
    const otherFolder = makeFolder({
      id: "33333333-3333-4333-8333-333333333333",
      deviceId: "device-other",
      deviceName: "Desktop PC",
      name: "other-repo",
      hostPath: "/Users/other/repo"
    });
    const bootstrap = { hostFolders: [localFolder, otherFolder] } as unknown as RunBootstrap;
    const result = await prepareRunHostFolders({
      options: makeOptions({ [localFolder.grantId]: realFolder }),
      bootstrap,
      host: false
    });

    expect(result).toEqual([
      expect.objectContaining({ id: localFolder.id, status: "mounted", hostPath: realFolder, mountedPath: realFolder }),
      expect.objectContaining({ id: otherFolder.id, status: "skipped_other_device", mountedPath: undefined })
    ]);
  });

  it("refuses unauthorized folders or mismatched grant paths with StorageNotReadyError", async () => {
    const folder = makeFolder();
    const bootstrap = { hostFolders: [folder] } as unknown as RunBootstrap;

    await expect(
      prepareRunHostFolders({ options: makeOptions({}), bootstrap, host: false })
    ).rejects.toThrow(StorageNotReadyError);

    await expect(
      prepareRunHostFolders({ options: makeOptions({ [folder.grantId]: tmpDir }), bootstrap, host: false })
    ).rejects.toThrow(/not authorized/);
  });

  it("refuses missing or non-directory granted paths with StorageNotReadyError", async () => {
    const missingPath = path.join(tmpDir, "missing");
    const missingFolder = makeFolder({ hostPath: missingPath });
    await expect(
      prepareRunHostFolders({
        options: makeOptions({ [missingFolder.grantId]: missingPath }),
        bootstrap: { hostFolders: [missingFolder] } as unknown as RunBootstrap,
        host: false
      })
    ).rejects.toThrow(/unavailable/);

    const fileFolder = makeFolder({ hostPath: realFile });
    await expect(
      prepareRunHostFolders({
        options: makeOptions({ [fileFolder.grantId]: realFile }),
        bootstrap: { hostFolders: [fileFolder] } as unknown as RunBootstrap,
        host: false
      })
    ).rejects.toThrow(/unavailable/);
  });
});

describe("verifySandboxHostFolders", () => {
  it("probes read/write access inside the sandbox without writing to the folder", async () => {
    const executeShellCommand = vi.fn().mockResolvedValue({ exitCode: 0, timedOut: false, aborted: false, stdout: "", stderr: "" });
    await verifySandboxHostFolders({
      sandbox: { executeShellCommand },
      paths: [realFolder],
      taskDir: "/task",
      readOnly: false
    });

    expect(executeShellCommand).toHaveBeenCalledTimes(1);
    const command = executeShellCommand.mock.calls[0][0].command as string;
    expect(command).toContain("statSync");
    expect(command).toContain("W_OK");
    expect(command).not.toContain("writeFileSync");
  });

  it("throws StorageNotReadyError when Docker cannot access the mount", async () => {
    const executeShellCommand = vi.fn().mockResolvedValue({ exitCode: 1, timedOut: false, aborted: false, stdout: "", stderr: "EACCES" });
    await expect(
      verifySandboxHostFolders({
        sandbox: { executeShellCommand },
        paths: [realFolder],
        taskDir: "/task",
        readOnly: true
      })
    ).rejects.toThrow(StorageNotReadyError);
  });
});
