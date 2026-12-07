import type Docker from "dockerode";
import type { SandboxContainerOptions, SandboxSecurityHostConfig } from "./docker-sandbox.js";
import {
  SANDBOX_ENVIRONMENT_ID_LABEL_KEY,
  SANDBOX_LABEL_KEY,
  SANDBOX_PARENT_CONTAINER_ID_LABEL_KEY,
  SANDBOX_PURPOSE_LABEL_KEY,
  SANDBOX_RUN_ID_LABEL_KEY,
  SANDBOX_SESSION_ID_LABEL_KEY,
  SANDBOX_TASK_ID_LABEL_KEY,
  SANDBOX_WORKSPACE_ID_LABEL_KEY
} from "./docker-sandbox-errors.js";
import type { SandboxContainerIdentity } from "./docker-sandbox-identity.js";
import type { ResolvedSandboxMount } from "./docker-sandbox-mounts.js";
import type { SandboxConfig } from "./sandbox.js";

type HostConfig = NonNullable<Docker.ContainerCreateOptions["HostConfig"]>;

function buildMountHostConfig(mounts: ResolvedSandboxMount[]): Pick<HostConfig, "Mounts" | "Binds"> {
  if (process.platform === "win32") {
    return {
      Mounts: mounts.map((mount) => ({
        Type: "bind" as const, Source: mount.source.replace(/\\/g, "/"), Target: mount.destination, ReadOnly: mount.readOnly
      }))
    };
  }
  return { Binds: buildSandboxBindList(mounts) };
}

export function buildSandboxBindList(mounts: ResolvedSandboxMount[]): string[] {
  return mounts.map((mount) => `${mount.source}:${mount.destination}:${mount.readOnly ? "ro" : "rw"}`);
}

/** Publishes each requested container port on the host, on loopback unless another address is given. */
function applyPortBindings(hostConfig: HostConfig, options: SandboxContainerOptions): Docker.ContainerCreateOptions["ExposedPorts"] | null {
  const requestedPorts = (options.ports ?? [])
    .filter((port) => Number.isInteger(port.containerPort) && port.containerPort > 0 && port.containerPort <= 65535);
  if (requestedPorts.length === 0) {
    return null;
  }

  const exposedPorts: Docker.ContainerCreateOptions["ExposedPorts"] = {};
  hostConfig.PortBindings = {};
  for (const port of requestedPorts) {
    const key = `${port.containerPort}/tcp`;
    exposedPorts[key] = {};
    hostConfig.PortBindings[key] = [{
      HostIp: port.hostIp ?? "127.0.0.1",
      HostPort: port.hostPort ? String(port.hostPort) : ""
    }];
  }
  return exposedPorts;
}

function applyResourceLimits(hostConfig: HostConfig, config: SandboxConfig, options: SandboxContainerOptions): void {
  const memoryMb = options.resources?.memoryMb ?? config.resources.memoryMb;
  const cpus = options.resources?.cpus ?? config.resources.cpus;
  if (config.runtime) {
    hostConfig.Runtime = config.runtime;
  }
  if (typeof memoryMb === "number") {
    hostConfig.Memory = memoryMb * 1024 * 1024;
    // Equal to Memory, so a sandbox at its limit is OOM-killed instead of pushing the host into swap.
    hostConfig.MemorySwap = hostConfig.Memory;
  }
  if (config.cgroupParent) {
    hostConfig.CgroupParent = config.cgroupParent;
  }
  if (typeof cpus === "number") {
    hostConfig.NanoCpus = Math.max(1, Math.floor(cpus * 1_000_000_000));
  }
}

/**
 * The locked-down host settings of a sandbox container: its mounts, network, read-only root,
 * dropped capabilities, published ports and resource limits.
 */
export function buildSandboxHostConfig(input: {
  config: SandboxConfig;
  options: SandboxContainerOptions;
  mounts: ResolvedSandboxMount[];
  identity: SandboxContainerIdentity;
  security: SandboxSecurityHostConfig;
}): { hostConfig: HostConfig; exposedPorts: Docker.ContainerCreateOptions["ExposedPorts"] | null } {
  const { config, identity, options } = input;
  const hostConfig: HostConfig = {
    AutoRemove: false,
    ...buildMountHostConfig(input.mounts),
    NetworkMode: options.networkEnabled ? undefined : "none",
    PidsLimit: options.resources?.pids ?? config.resources.pids,
    ReadonlyRootfs: true,
    ...input.security,
    CapDrop: ["ALL"],
    ...(identity.groupAdd ? { GroupAdd: identity.groupAdd } : {}),
    Tmpfs: {
      "/tmp": "rw,exec,nosuid"
    }
  };
  const exposedPorts = applyPortBindings(hostConfig, options);
  applyResourceLimits(hostConfig, config, options);
  return { hostConfig, exposedPorts };
}

/** Labels that let cleanup find a sandbox by purpose, workspace, project, task, run, session and parent. */
export function buildSandboxLabels(options: SandboxContainerOptions, parentContainerId: string | null): Record<string, string> {
  const labels: Record<string, string> = {
    [SANDBOX_LABEL_KEY]: "true",
    [SANDBOX_PURPOSE_LABEL_KEY]: options.labels.purpose
  };
  if (options.labels.deviceId) labels["meowbert.local.device"] = options.labels.deviceId;
  if (options.labels.workspaceId) {
    labels[SANDBOX_WORKSPACE_ID_LABEL_KEY] = options.labels.workspaceId;
  }
  if (options.labels.environmentId) {
    labels[SANDBOX_ENVIRONMENT_ID_LABEL_KEY] = options.labels.environmentId;
  }
  if (options.labels.taskId) {
    labels[SANDBOX_TASK_ID_LABEL_KEY] = options.labels.taskId;
  }
  if (options.labels.runId) {
    labels[SANDBOX_RUN_ID_LABEL_KEY] = options.labels.runId;
  }
  if (options.labels.sessionId) {
    labels[SANDBOX_SESSION_ID_LABEL_KEY] = options.labels.sessionId;
  }
  if (parentContainerId) {
    labels[SANDBOX_PARENT_CONTAINER_ID_LABEL_KEY] = parentContainerId;
  }
  return labels;
}
