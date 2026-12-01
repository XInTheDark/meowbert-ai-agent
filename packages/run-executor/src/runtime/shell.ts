import fs from "node:fs";
import path from "node:path";
import type { MachineHandle as DockerSandboxHandle } from "@meowbert/shared/docker-sandbox";
import { assertTaskWritePath, ensureSandboxWritablePath, isWithinPath } from "@meowbert/shared";
import { resolveTaskInputDir } from "../tasks/task-paths.js";


export interface ShellExecutionInput {
  sandbox: DockerSandboxHandle;
  shell: string;
  command: string;
  taskDir: string;
  envRoot: string;
  envOverrides?: Record<string, string>;
  stdin?: string;
  timeoutMs: number;
  maxOutputKb: number;
  abortSignal?: AbortSignal;
}

export interface ShellExecutionResult {
  command: string;
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
  aborted: boolean;
  stdoutLength?: number;
  stderrLength?: number;
  sandboxCrash?: string | null;
}

export function buildShellEnvironment(taskDir: string, envRoot: string, envOverrides?: Record<string, string>): Record<string, string> {
  return {
    TASK_DIR: path.resolve(taskDir),
    ENV_ROOT: path.resolve(envRoot),
    TASK_INPUT_DIR: resolveTaskInputDir(taskDir),
    PWD: path.resolve(taskDir),
    HOME: path.resolve(envRoot),
    ...(envOverrides ?? {})
  };
}

export async function ensureTaskWorkspace(taskDir: string, envRoot: string): Promise<void> {
  const resolvedTaskDir = path.resolve(taskDir);
  const resolvedEnvRoot = path.resolve(envRoot);

  if (!isWithinPath(resolvedEnvRoot, resolvedTaskDir)) {
    throw new Error(`Task workspace must be nested inside environment root: ${resolvedTaskDir}`);
  }

  fs.mkdirSync(taskDir, { recursive: true });
  const taskInputDir = resolveTaskInputDir(resolvedTaskDir);
  fs.mkdirSync(taskInputDir, { recursive: true });
  assertTaskWritePath(
    {
      taskDir: resolvedTaskDir,
      envRoot: resolvedEnvRoot
    },
    resolvedTaskDir
  );

  // Only the directory chain down to the inputs folder: a recursive pass would touch every
  // file in the task directory on each run, which takes minutes on network-mounted storage.
  await ensureSandboxWritablePath({
    rootPath: resolvedEnvRoot,
    targetPath: taskInputDir
  });
}

export function executeShellCommand(input: ShellExecutionInput): Promise<ShellExecutionResult> {
  return input.sandbox.executeShellCommand({
    shell: input.shell,
    command: input.command,
    workingDir: input.taskDir,
    env: buildShellEnvironment(input.taskDir, input.envRoot, input.envOverrides),
    ...(input.stdin !== undefined ? { stdin: input.stdin } : {}),
    timeoutMs: input.timeoutMs,
    maxOutputKb: input.maxOutputKb,
    abortSignal: input.abortSignal
  });
}
