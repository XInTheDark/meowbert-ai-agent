import type { DockerSandboxHandle } from "@meowbert/shared/docker-sandbox";
import { workerSandboxManager } from "../runtime/sandbox.js";
import { buildTaskSandboxMounts } from "@meowbert/run-executor/agent/task-write-scope";
import { ensureTaskSourceMounts, releaseTaskSourceMounts } from "../agent/live-sync-client.js";
import { prepareTaskSourceMounts, verifyTaskSourceMounts } from "../agent/live-sync-mounts.js";
import { createRecoverableSandboxController, type SandboxController } from "../agent/recoverable-sandbox.js";
import { resolvePersistentRuntimeLimit } from "../runtime/persistent-shell-credits.js";
import { adoptWarmSandbox, loadSandboxKeepWarmMinutes, parkWarmSandbox, type WarmSandboxFingerprint } from "./warm-sandboxes.js";
import { ensureTaskHistoryDir, ensureTaskScratchDir } from "../tasks/task-scratch.js";
import type { MachineHost, MachineProvider, MachineSpec } from "@meowbert/run-executor/agent/ports/machine-host";

async function createSandbox(spec: MachineSpec): Promise<DockerSandboxHandle> {
  const mounts = await buildTaskSandboxMounts({
    envRoot: spec.envRoot,
    workspaceRoot: spec.workspaceRoot,
    taskScratchDir: spec.taskScratchDir,
    taskHistoryDir: spec.taskHistoryDir,
    readOnly: spec.readOnly,
    skillsRootDir: spec.skillsRootDir
  });
  await spec.log("Built sandbox mount plan.", {
    stage: "startup.sandbox.mount_plan",
    phase: "success",
    mountCount: mounts.length,
    writableMountCount: mounts.filter((mount) => mount.readOnly !== true).length,
    mounts: mounts.map((mount) => ({
      path: mount.path,
      readOnly: mount.readOnly === true,
      optional: mount.optional === true
    }))
  });
  const sourceMountPaths = await ensureTaskSourceMounts({
    userId: spec.actorUserId,
    taskId: spec.taskId,
    workspaceId: spec.workspaceId
  });
  const sourceMounts = await prepareTaskSourceMounts(sourceMountPaths, spec.readOnly);
  const sandbox = await workerSandboxManager.createPersistentSandbox({
    workingDir: spec.taskDir,
    networkEnabled: spec.networkEnabled,
    mounts: [...mounts, ...sourceMounts],
    env: spec.env,
    runAsRoot: spec.runAsRoot,
    resources: spec.resources,
    signal: spec.signal,
    labels: {
      purpose: "task-run",
      workspaceId: spec.workspaceId,
      environmentId: spec.environmentId,
      taskId: spec.taskId,
      runId: spec.runId
    },
    onLifecycleEvent: async (event) => {
      await spec.log(event.message, {
        stage: `startup.${event.stage}`,
        phase: event.phase,
        ...(event.payload ?? {})
      });
    }
  });
  try {
    await verifyTaskSourceMounts(sandbox, sourceMountPaths, spec.taskDir);
    await spec.prepareSandbox?.(sandbox);
    return sandbox;
  } catch (error) {
    await sandbox.stop();
    throw error;
  }
}

async function createLoggedSandbox(spec: MachineSpec): Promise<DockerSandboxHandle> {
  await spec.log("Creating task sandbox.", { stage: "startup.sandbox", phase: "start" });
  try {
    const sandbox = await createSandbox(spec);
    await spec.log("Created task sandbox.", {
      stage: "startup.sandbox",
      phase: "success",
      taskDir: spec.taskDir,
      networkEnabled: spec.networkEnabled,
      runAsRoot: spec.runAsRoot
    });
    return sandbox;
  } catch (error) {
    await spec.log("Failed to create task sandbox.", {
      stage: "startup.sandbox",
      phase: "error",
      error: error instanceof Error ? error.message : String(error)
    });
    throw error;
  }
}

function warmFingerprint(spec: MachineSpec): WarmSandboxFingerprint {
  return { actorUserId: spec.actorUserId, networkEnabled: spec.networkEnabled, runAsRoot: spec.runAsRoot, readOnly: spec.readOnly };
}

// Parks the run's sandbox when the task keeps it warm; otherwise the caller stops it.
async function maybeParkSandbox(spec: MachineSpec, controller: SandboxController, releaseSourceMounts: () => Promise<void>): Promise<boolean> {
  const minutes = await loadSandboxKeepWarmMinutes(spec.taskId).catch(() => null);
  if (!minutes) return false;
  const sandbox = controller.detach();
  if (!sandbox) return false;
  const runtimeLimit = spec.actorUserId ? await resolvePersistentRuntimeLimit(spec.actorUserId).catch(() => 0) : null;
  const parked = await parkWarmSandbox({
    taskId: spec.taskId,
    userId: spec.actorUserId,
    runtimeLimit,
    sandbox,
    fingerprint: warmFingerprint(spec),
    minutes,
    release: releaseSourceMounts
  }).catch(() => false);
  if (parked) {
    await spec.log("Kept the task sandbox warm for the next run.", { stage: "sandbox.warm", phase: "success", minutes });
    return true;
  }
  await spec.log("Stopped the task sandbox: the persistent runtime limit is reached.", { stage: "sandbox.warm", phase: "warn" });
  await sandbox.stop();
  await releaseSourceMounts();
  return true;
}

async function startSandboxMachine(spec: MachineSpec): Promise<MachineHost> {
  const releaseSourceMounts = () => releaseTaskSourceMounts({
    userId: spec.actorUserId,
    taskId: spec.taskId,
    workspaceId: spec.workspaceId
  }).catch(() => undefined);
  const create = () => createLoggedSandbox(spec);
  try {
    const warm = await adoptWarmSandbox({ taskId: spec.taskId, runId: spec.runId, fingerprint: warmFingerprint(spec) });
    if (warm) {
      await spec.log("Reused the task's warm sandbox.", { stage: "sandbox.warm", phase: "success" });
      await spec.prepareSandbox?.(warm);
    }
    const controller = createRecoverableSandboxController({
      create,
      initial: warm,
      warmUp: spec.startEagerly,
      onRecovered: (recovery) => spec.log("Replaced crashed task sandbox.", {
        stage: "sandbox.recovery",
        phase: "success",
        detail: recovery.message
      })
    });
    return {
      sandbox: controller.sandbox,
      initialize: controller.initializeSandbox,
      stop: async () => {
        if (await maybeParkSandbox(spec, controller, releaseSourceMounts)) return;
        await controller.sandbox.stop();
        await releaseSourceMounts();
      }
    };
  } catch (error) {
    await releaseSourceMounts();
    throw error;
  }
}

// Runs task commands in containers on this host's Docker daemon.
export const sandboxMachineProvider: MachineProvider = {
  prepareScratchDir: (input) => ensureTaskScratchDir(input),
  prepareHistoryDir: (input) => ensureTaskHistoryDir(input),
  start: startSandboxMachine
};
