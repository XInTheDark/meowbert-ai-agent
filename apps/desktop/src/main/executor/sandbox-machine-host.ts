import fs from "node:fs/promises";
import path from "node:path";
import { DockerSandboxManager } from "@meowbert/shared/docker-sandbox";
import { getSandboxNetworkEnabled, type SandboxConfig } from "@meowbert/shared";
import { buildTaskSandboxMounts } from "@meowbert/run-executor/agent/task-write-scope";
import { desktopDockerHost } from "../sandbox-image/manager";
import { verifySandboxLiveFolders } from "../live-folders/sandbox-probe";
import { isDockerMountSharingError, verifySandboxHostFolders } from "./host-folders";
import { StorageNotReadyError } from "../storage/storage-not-ready";
import type { MachineHost, MachineProvider, MachineSpec } from "@meowbert/run-executor/agent/ports/machine-host";

export interface DesktopSandboxMachineOptions {
  image: string;
  storageRoot: string;
  backendId: string;
  installId: string;
  deviceId: string;
  dockerHost?: string;
  scratchRoot: string;
  skillsRootDir: string | null;
  liveFolderPaths?: string[];
  hostFolderPaths?: string[];
  resources?: SandboxConfig["resources"];
}

function makeSandboxConfig(options: DesktopSandboxMachineOptions): SandboxConfig {
  return {
    provider: "docker",
    image: options.image,
    dockerHost: options.dockerHost ?? desktopDockerHost(),
    startTimeoutMs: 30_000,
    sessionIdleTimeoutMs: 45 * 60 * 1_000,
    envPassthroughPatterns: [],
    resources: options.resources ?? { pids: 256, memoryMb: 2048, cpus: 2, storageMb: 4096 }
  };
}

export function createDesktopSandboxMachineProvider(options: DesktopSandboxMachineOptions): MachineProvider {
  const manager = new DockerSandboxManager(makeSandboxConfig(options));
  return {
    async prepareScratchDir(input) {
      const scratch = path.join(options.scratchRoot, input.workspaceId, input.taskId);
      await fs.mkdir(scratch, { recursive: true });
      return scratch;
    },
    async prepareHistoryDir(input) {
      const dir = path.join(options.scratchRoot, ".history", input.workspaceId, input.taskId);
      await fs.mkdir(dir, { recursive: true });
      return dir;
    },
    async start(spec: MachineSpec): Promise<MachineHost> {
      await verifyDockerStorage(manager, options);
      await fs.mkdir(spec.taskDir, { recursive: true });
      const mounts = await buildTaskSandboxMounts({
        workspaceRootIsStorageUnit: spec.workspaceRootRelative === "",
        envRoot: spec.envRoot,
        workspaceRoot: spec.workspaceRoot,
        taskScratchDir: spec.taskScratchDir,
        taskHistoryDir: spec.taskHistoryDir,
        readOnly: spec.readOnly,
        skillsRootDir: process.platform === "win32" ? null : options.skillsRootDir
      });
      const hostFolderPaths = options.hostFolderPaths ?? [];
      let sandbox: Awaited<ReturnType<DockerSandboxManager["createPersistentSandbox"]>>;
      try {
        sandbox = await manager.createPersistentSandbox({
          workingDir: spec.taskDir,
          networkEnabled: spec.networkEnabled,
          mounts: [
            ...mounts,
            ...(options.liveFolderPaths ?? []).map((folder) => ({ path: folder, readOnly: spec.readOnly })),
            ...hostFolderPaths.map((folder) => ({ path: folder, readOnly: spec.readOnly }))
          ],
          env: spec.env,
          runAsRoot: spec.runAsRoot,
          resources: {
            memoryMb: Math.min(spec.resources.memoryMb ?? 2048, options.resources?.memoryMb ?? 2048),
            cpus: Math.min(spec.resources.cpus ?? 2, options.resources?.cpus ?? 2),
            pids: Math.min(spec.resources.pids ?? 256, options.resources?.pids ?? 256)
          },
          signal: spec.signal,
          labels: {
            purpose: "task-run",
            deviceId: options.deviceId,
            workspaceId: spec.workspaceId,
            environmentId: spec.environmentId,
            taskId: spec.taskId,
            runId: spec.runId
          },
          onLifecycleEvent: async (event) => spec.log(event.message, {
            stage: `desktop.${event.stage}`,
            phase: event.phase,
            ...(event.payload ?? {})
          })
        });
      } catch (error) {
        if (hostFolderPaths.length > 0 && isDockerMountSharingError(error)) {
          throw new StorageNotReadyError("Waiting for storage: Docker Desktop cannot mount an attached host folder. Share that folder in Docker Desktop File Sharing settings and retry Local Execution.");
        }
        throw error;
      }
      try {
        await verifySandboxLiveFolders({ sandbox, paths: options.liveFolderPaths ?? [], taskDir: spec.taskDir, readOnly: spec.readOnly });
        await verifySandboxHostFolders({ sandbox, paths: hostFolderPaths, taskDir: spec.taskDir, readOnly: spec.readOnly });
        await spec.prepareSandbox?.(sandbox);
      } catch (error) {
        await sandbox.stop();
        throw error;
      }
      return {
        sandbox,
        initialize: async () => ({ alreadyInitialized: true }),
        stop: () => sandbox.stop()
      };
    }
  };
}

export function sandboxNetworkEnabled(payload: Record<string, unknown>): boolean {
  return getSandboxNetworkEnabled(payload);
}


export async function verifyDockerStorage(manager: DockerSandboxManager, options: DesktopSandboxMachineOptions): Promise<void> {
  const probe = await manager.createPersistentSandbox({
    workingDir: options.storageRoot, networkEnabled: false, runAsRoot: true,
    mounts: [{ path: options.storageRoot }],
    labels: { purpose: "shell-exec", deviceId: options.deviceId }
  });
  try {
    const script = [
      "const fs = require('fs');",
      "const path = require('path');",
      "const root = process.cwd();",
      "const marker = JSON.parse(fs.readFileSync(path.join(root, " + JSON.stringify(options.backendId.startsWith("workspace:") ? ".meowbert-workspace.json" : ".meowbert-storage.json") + "), 'utf8'));",
      options.backendId.startsWith("workspace:")
        ? "if (marker.version !== 1 || marker.workspaceId !== " + JSON.stringify(options.backendId.slice(10)) + ") throw Error('Wrong workspace');"
        : "if (marker.version !== 1 || marker.backendId !== " + JSON.stringify(options.backendId) + " || marker.installId !== " + JSON.stringify(options.installId) + ") throw Error('Wrong storage backend');",
      "const probe = path.join(root, '.meowbert-probe-' + " + JSON.stringify(options.deviceId) + " + '-' + require('crypto').randomUUID());",
      "fs.writeFileSync(probe, 'docker-probe', {flag:'wx'}); fs.unlinkSync(probe);"
    ].join(" ");
    const command = "node -e '" + script.replaceAll("'", "'\"'\"'") + "'";
    const result = await probe.executeShellCommand({ command, shell: "/bin/bash", workingDir: options.storageRoot, timeoutMs: 10_000, maxOutputKb: 16 });
    if (result.exitCode !== 0) throw new Error("Docker Desktop cannot access the selected storage root: " + result.stderr);
  } finally { await probe.stop(); }
}

export async function probeDesktopSandboxStorage(options: DesktopSandboxMachineOptions): Promise<void> {
  await verifyDockerStorage(new DockerSandboxManager(makeSandboxConfig(options)), options);
}
