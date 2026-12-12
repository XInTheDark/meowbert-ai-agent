import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { PackvcsRunSettings } from "@meowbert/shared";
import type { MachineHandle, SandboxExecCommandInput } from "@meowbert/shared/docker-sandbox";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPackvcsRuntime, packvcsShellEnvironment, planRunPackvcs } from "./packvcs-runtime.js";
import type { RunBootstrap } from "./ports/run-bootstrap.js";

// Runs the setup with a real shell, standing in for the sandbox.
const shell = {
  executeShellCommand: (input: SandboxExecCommandInput) => new Promise((resolve) => {
    const child = spawn("/bin/sh", ["-c", input.command], { cwd: input.workingDir, env: { PATH: process.env.PATH, ...input.env } });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += String(chunk); });
    child.on("close", (exitCode) => resolve({ exitCode, stderr, stdout: "" }));
    child.stdin.end(input.stdin ?? "");
  })
} as unknown as MachineHandle;

let root: string;
const log = vi.fn(async () => {});
beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), "packvcs-")); log.mockClear(); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

const settings = (revision: number, rcloneConfig: string | null): PackvcsRunSettings =>
  ({ revision, rcloneConfig, installationId: "meowbert-0123456789ab", repositories: "rclone://gdrive:repos" });
const runtime = (value: PackvcsRunSettings) =>
  createPackvcsRuntime({ settings: value, directory: path.join(root, "unit", ".meowbert", "packvcs"), taskScratchDir: root, log });
const read = (name: string) => fs.readFile(path.join(root, "unit", ".meowbert", "packvcs", name), "utf8");

describe.skipIf(process.platform === "win32")("packvcs run setup", () => {
  it("writes the workspace's config and installation id where the shell variables point", async () => {
    const setup = runtime(settings(1, "[gdrive]\ntype = drive\n"));
    await setup.prepareSandbox(shell);
    expect(await fs.readFile(setup.env.RCLONE_CONFIG, "utf8")).toBe("[gdrive]\ntype = drive\n");
    expect(await fs.readFile(path.join(setup.env.PACKVCS_CONFIG_DIR, "client_id"), "utf8")).toBe("meowbert-0123456789ab\n");
    expect((await fs.stat(setup.env.RCLONE_CONFIG)).mode & 0o007).toBe(0);
    expect(setup.env.PACKVCS_CACHE_DIR).toBe(path.join(root, "packvcs-cache"));
    expect(setup.env.MEOWBERT_PACKVCS_REPOSITORIES).toBe("rclone://gdrive:repos");
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps tokens rclone refreshed until the setup changes, and never goes back to an older one", async () => {
    await runtime(settings(1, "[gdrive]\ntoken = old\n")).prepareSandbox(shell);
    await fs.writeFile(path.join(root, "unit", ".meowbert", "packvcs", "rclone.conf"), "[gdrive]\ntoken = refreshed\n");
    await runtime(settings(1, "[gdrive]\ntoken = old\n")).prepareSandbox(shell);
    expect(await read("rclone.conf")).toBe("[gdrive]\ntoken = refreshed\n");
    await runtime(settings(2, "[gdrive]\ntoken = new\n")).prepareSandbox(shell);
    await runtime(settings(1, "[gdrive]\ntoken = old\n")).prepareSandbox(shell);
    expect(await read("rclone.conf")).toBe("[gdrive]\ntoken = new\n");
    expect(log).not.toHaveBeenCalled();
  });

  it("deletes the copy once the setup is removed", async () => {
    await runtime(settings(1, "[gdrive]\n")).prepareSandbox(shell);
    const removed = runtime(settings(2, null));
    expect(removed.env).toEqual({});
    await removed.prepareSandbox(shell);
    await expect(read("rclone.conf")).rejects.toThrow();
    expect(log).not.toHaveBeenCalled();
  });

  it("replaces a planted symlink without writing through it", async () => {
    const directory = path.join(root, "unit", ".meowbert", "packvcs");
    const outside = path.join(root, "outside");
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(outside, "untouched");
    await fs.symlink(outside, path.join(directory, "rclone.conf"));
    await runtime(settings(1, "[gdrive]\n")).prepareSandbox(shell);
    expect(await fs.readFile(outside, "utf8")).toBe("untouched");
    expect((await fs.lstat(path.join(directory, "rclone.conf"))).isFile()).toBe(true);
  });

  it("reports a failed setup without failing the sandbox", async () => {
    await fs.writeFile(path.join(root, "unit"), "not a directory");
    await runtime(settings(1, "[gdrive]\n")).prepareSandbox(shell);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("packvcs"), expect.objectContaining({ phase: "error" }));
  });
});

describe("packvcs run planning", () => {
  const bootstrap = (input: { readOnly?: boolean; unitIsRoot?: boolean; packvcs?: PackvcsRunSettings | null }) => ({
    packvcs: input.packvcs === undefined ? settings(1, "[gdrive]\n") : input.packvcs,
    roots: { workspaceRoot: "/storage/ws/root", envRoot: "/storage/ws/environments/p", ...(input.unitIsRoot ? { workspaceRootRelative: "" } : {}) },
    snapshot: { task: { read_only: input.readOnly === true } }
  }) as unknown as RunBootstrap;
  const plan = (value: RunBootstrap, hostMode = false) => planRunPackvcs({ bootstrap: value, hostMode, taskScratchDir: "/scratch", log });

  it("keeps the files beside the workspace, or inside a folder that is the whole workspace", () => {
    expect(plan(bootstrap({}))?.env.RCLONE_CONFIG).toBe(path.join("/storage/ws", ".meowbert", "packvcs", "rclone.conf"));
    expect(plan(bootstrap({ unitIsRoot: true }))?.env.RCLONE_CONFIG).toBe(path.join("/storage/ws/root", ".meowbert", "packvcs", "rclone.conf"));
  });

  it("sets nothing up for read-only runs, host runs or workspaces without a setup", () => {
    expect(plan(bootstrap({ readOnly: true }))).toBeNull();
    expect(plan(bootstrap({}), true)).toBeNull();
    expect(plan(bootstrap({ packvcs: null }))).toBeNull();
  });
});

describe("packvcs shell variables", () => {
  it("keeps the installation id and cache in scratch space when the workspace has no setup", () => {
    expect(packvcsShellEnvironment({ runtime: null, hostMode: false, taskScratchDir: "/scratch/t-1" })).toEqual({
      PACKVCS_CONFIG_DIR: "/scratch/t-1/packvcs-config",
      PACKVCS_CACHE_DIR: "/scratch/t-1/packvcs-cache"
    });
    expect(packvcsShellEnvironment({ runtime: runtime(settings(1, null)), hostMode: false, taskScratchDir: "/scratch/t-1" }).PACKVCS_CONFIG_DIR)
      .toBe("/scratch/t-1/packvcs-config");
  });

  it("uses the workspace's setup when there is one, and leaves a host run's own packvcs alone", () => {
    const setup = runtime(settings(1, "[gdrive]\ntype = drive\n"));
    expect(packvcsShellEnvironment({ runtime: setup, hostMode: false, taskScratchDir: "/scratch/t-1" })).toEqual(setup.env);
    expect(packvcsShellEnvironment({ runtime: null, hostMode: true, taskScratchDir: "/scratch/t-1" })).toEqual({});
  });
});
