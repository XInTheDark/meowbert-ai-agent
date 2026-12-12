import {
  resolveWorkspaceEnvironmentReadableMountPaths,
  resolveWorkspaceSandboxRoot
} from "@meowbert/shared";
import fs from "node:fs/promises";
import { resolveMemoryHistoryDir } from "@meowbert/shared/memory-history";
import type { SandboxMountPath } from "@meowbert/shared/docker-sandbox";

export function resolveApplyPatchWritableRoots(input: {
  taskDir: string;
  taskScratchDir: string;
  envRoot: string;
  workspaceRoot: string;
  workspaceRootIsStorageUnit?: boolean;
  readOnly: boolean;
}): string[] {
  if (!input.readOnly) {
    return [
      input.taskDir,
      input.taskScratchDir,
      input.envRoot,
      resolveWorkspaceSandboxRoot(input.workspaceRoot, input.workspaceRootIsStorageUnit)
    ];
  }

  return [input.taskScratchDir];
}

export async function resolveTaskReadableMountPaths(input: {
  envRoot: string;
  workspaceRoot: string;
  workspaceRootIsStorageUnit?: boolean;
}): Promise<string[]> {
  return resolveWorkspaceEnvironmentReadableMountPaths({
    envRoot: input.envRoot,
    workspaceRoot: input.workspaceRoot,
    workspaceRootIsStorageUnit: input.workspaceRootIsStorageUnit
  });
}

const HISTORY_CHECK_TIMEOUT_MS = 2_000;

// Workspace storage can be a slow network mount, so a check that takes too long counts as missing.
async function existingDirectory(dir: string): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), HISTORY_CHECK_TIMEOUT_MS); });
  const check = fs.stat(dir).then((stats) => stats.isDirectory(), () => false);
  try {
    return await Promise.race([check, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// Inside the writable workspace mount, so a task can't delete Memory history. Only once the worker
// has copied history there: Docker would otherwise create the folder on storage for every task.
// Device workspaces keep their history on the server.
async function memoryHistoryMount(input: { workspaceRoot: string; workspaceRootIsStorageUnit?: boolean }): Promise<SandboxMountPath[]> {
  if (input.workspaceRootIsStorageUnit) return [];
  const dir = resolveMemoryHistoryDir(input.workspaceRoot);
  return await existingDirectory(dir) ? [{ path: dir, readOnly: true, optional: true }] : [];
}

export async function buildTaskSandboxMounts(input: {
  envRoot: string;
  workspaceRoot: string;
  workspaceRootIsStorageUnit?: boolean;
  taskScratchDir: string;
  taskHistoryDir: string;
  readOnly: boolean;
  skillsRootDir: string | null;
}): Promise<SandboxMountPath[]> {
  const readableMountPaths = await resolveTaskReadableMountPaths({
    envRoot: input.envRoot,
    workspaceRoot: input.workspaceRoot,
    workspaceRootIsStorageUnit: input.workspaceRootIsStorageUnit
  });

  return [
    ...readableMountPaths.map((mountPath) => ({
      path: mountPath,
      ...(input.readOnly ? { readOnly: true } : {})
    })),
    { path: input.taskScratchDir },
    { path: input.taskHistoryDir, readOnly: true },
    ...await memoryHistoryMount(input),
    ...(input.skillsRootDir ? [{ path: input.skillsRootDir, readOnly: true, optional: true }] : [])
  ];
}
