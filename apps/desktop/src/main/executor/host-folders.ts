import fs from "node:fs/promises";
import path from "node:path";
import type { RunHostFolder } from "@meowbert/shared";
import { toSandboxPath, type MachineHandle } from "@meowbert/shared/docker-sandbox";
import type { RunBootstrap } from "@meowbert/run-executor/agent/ports/run-bootstrap";
import { StorageNotReadyError } from "../storage/storage-not-ready";
import type { DesktopLocalExecutorOptions } from "./local-executor";

export async function prepareRunHostFolders(input: {
  options: DesktopLocalExecutorOptions;
  bootstrap: RunBootstrap;
  host: boolean;
}): Promise<RunHostFolder[]> {
  const folders = input.bootstrap.hostFolders ?? [];
  if (folders.length === 0) {
    return [];
  }

  const grants = (await input.options.getHostFolderGrants?.()) ?? {};
  const resolved: RunHostFolder[] = [];

  for (const folder of folders) {
    if (folder.deviceId !== input.options.deviceId) {
      resolved.push({
        ...folder,
        status: "skipped_other_device",
        mountedPath: undefined
      });
      continue;
    }

    const grantedPath = grants[folder.grantId];
    if (!grantedPath || path.resolve(folder.hostPath) !== grantedPath) {
      throw new StorageNotReadyError(
        `Waiting for storage: attached host folder "${folder.name}" is not authorized on this device. Remove and re-attach it from Desktop.`
      );
    }

    let canonical: string;
    try {
      canonical = await fs.realpath(grantedPath);
      const stats = await fs.stat(canonical);
      if (!stats.isDirectory()) {
        throw new Error("Not a directory");
      }
    } catch {
      throw new StorageNotReadyError(
        `Waiting for storage: attached host folder is unavailable: ${grantedPath}`
      );
    }

    if (canonical !== grantedPath) {
      throw new StorageNotReadyError(
        `Waiting for storage: attached host folder "${folder.name}" moved or changed target. Remove and re-attach it from Desktop.`
      );
    }

    resolved.push({
      ...folder,
      hostPath: canonical,
      status: "mounted",
      mountedPath: input.host ? canonical : toSandboxPath(canonical)
    });
  }

  return resolved;
}

// Verify Docker Desktop can access each attached host folder without writing into the user's folder.
export async function verifySandboxHostFolders(input: {
  sandbox: Pick<MachineHandle, "executeShellCommand">;
  paths: string[];
  taskDir: string;
  readOnly: boolean;
}): Promise<void> {
  for (const root of [...new Set(input.paths)]) {
    const sandboxPath = toSandboxPath(root);
    const modeCheck = input.readOnly
      ? "fs.constants.R_OK"
      : "(fs.constants.R_OK | fs.constants.W_OK)";
    const script = "const fs = require('node:fs');"
      + `const p = ${JSON.stringify(sandboxPath)};`
      + "if (!fs.statSync(p).isDirectory()) process.exit(1);"
      + `fs.accessSync(p, ${modeCheck});`;
    const result = await input.sandbox.executeShellCommand({
      command: "node -e '" + script.replaceAll("'", "'\"'\"'") + "'",
      shell: "/bin/sh",
      workingDir: input.taskDir,
      timeoutMs: 10_000,
      maxOutputKb: 2
    });
    if (result.exitCode !== 0 || result.timedOut || result.aborted) {
      throw new StorageNotReadyError(
        `Waiting for storage: Docker Desktop cannot access the attached host folder (${root}). Check Docker Desktop file sharing and retry Local Execution.`
      );
    }
  }
}

export function isDockerMountSharingError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /mounts denied|not shared from the host|file sharing|path .* is not shared/i.test(message);
}
