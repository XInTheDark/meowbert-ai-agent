import path from "node:path";
import { resolveWorkspaceSandboxRoot, type PackvcsRunSettings } from "@meowbert/shared";
import type { MachineHandle } from "@meowbert/shared/docker-sandbox";
import type { RunBootstrap } from "./ports/run-bootstrap.js";

// Written from inside the sandbox, so nothing a task has planted in workspace storage can redirect
// a write made with the executor's own access. Every file is staged and renamed into place, and an
// older run never replaces a newer setup. The rclone config arrives on stdin.
const SETUP_SCRIPT = `set -eu
dir="$PACKVCS_SETUP_DIR"
mkdir -p "$dir"
applied=$(cat "$dir/revision" 2>/dev/null || echo 0)
if [ "$applied" -gt "$PACKVCS_SETUP_REVISION" ]; then cat >/dev/null; exit 0; fi
place() {
  staged=$(mktemp "$1.XXXXXX")
  cat >"$staged"
  chmod "$2" "$staged"
  mv -f "$staged" "$1"
}
if [ "$PACKVCS_SETUP_REMOVE" = 1 ]; then
  cat >/dev/null
  rm -f "$dir/rclone.conf"
else
  mkdir -p "$dir/config" "$dir/state"
  # An unchanged config is left alone: rclone writes refreshed tokens back into it.
  if [ "$applied" != "$PACKVCS_SETUP_REVISION" ] || [ ! -f "$dir/rclone.conf" ]; then
    place "$dir/rclone.conf" 660
  else
    cat >/dev/null
  fi
  if [ "$(cat "$dir/config/client_id" 2>/dev/null || true)" != "$PACKVCS_SETUP_ID" ]; then
    printf '%s\\n' "$PACKVCS_SETUP_ID" | place "$dir/config/client_id" 664
  fi
fi
printf '%s\\n' "$PACKVCS_SETUP_REVISION" | place "$dir/revision" 664
`;

export interface PackvcsRuntime {
  // Shell variables pointing packvcs and rclone at the workspace's setup.
  env: Record<string, string>;
  prepareSandbox: (sandbox: MachineHandle) => Promise<void>;
}

interface PackvcsRuntimeInput {
  settings: PackvcsRunSettings;
  directory: string;
  taskScratchDir: string;
  log: (message: string, payload: Record<string, unknown>) => Promise<void>;
}

// The whole workspace shares one installation id and state, so any of its projects can compact a
// repository another created. The download cache stays in scratch space, out of workspace storage.
function buildEnvironment({ settings, directory, taskScratchDir }: PackvcsRuntimeInput): Record<string, string> {
  if (!settings.rcloneConfig) return {};
  return {
    RCLONE_CONFIG: path.join(directory, "rclone.conf"),
    PACKVCS_CONFIG_DIR: path.join(directory, "config"),
    PACKVCS_STATE_DIR: path.join(directory, "state"),
    PACKVCS_CACHE_DIR: path.join(taskScratchDir, "packvcs-cache"),
    ...(settings.repositories ? { MEOWBERT_PACKVCS_REPOSITORIES: settings.repositories } : {})
  };
}

async function runSetup(input: PackvcsRuntimeInput, sandbox: MachineHandle): Promise<void> {
  const { settings } = input;
  const result = await sandbox.executeShellCommand({
    shell: "/bin/sh",
    command: SETUP_SCRIPT,
    workingDir: input.taskScratchDir,
    env: {
      PACKVCS_SETUP_DIR: input.directory,
      PACKVCS_SETUP_REVISION: String(settings.revision),
      PACKVCS_SETUP_ID: settings.installationId,
      PACKVCS_SETUP_REMOVE: settings.rcloneConfig ? "0" : "1"
    },
    stdin: settings.rcloneConfig ?? "",
    timeoutMs: 30_000,
    maxOutputKb: 16
  });
  if (result.exitCode !== 0) throw new Error(result.stderr.trim() || `exit code ${result.exitCode}`);
}

export function createPackvcsRuntime(input: PackvcsRuntimeInput): PackvcsRuntime {
  return {
    env: buildEnvironment(input),
    // A failed setup shouldn't take the run's sandbox with it: packvcs reports the missing remote.
    prepareSandbox: async (sandbox) => {
      try {
        await runSetup(input, sandbox);
      } catch (error) {
        await input.log("Couldn't set up the workspace's packvcs files.", {
          stage: "startup.packvcs",
          phase: "error",
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  };
}

// packvcs otherwise keeps its installation id and cache under $HOME, which in a sandbox is the
// project folder. That folder can be an rclone mount, where packvcs cannot create the id file
// (it is put in place without overwriting, which such mounts do not support), and a download
// cache does not belong in project files either. Without a workspace setup both go to scratch.
export function packvcsShellEnvironment(input: {
  runtime: PackvcsRuntime | null;
  hostMode: boolean;
  taskScratchDir: string;
}): Record<string, string> {
  if (input.hostMode) return {};
  return {
    PACKVCS_CONFIG_DIR: path.join(input.taskScratchDir, "packvcs-config"),
    PACKVCS_CACHE_DIR: path.join(input.taskScratchDir, "packvcs-cache"),
    ...input.runtime?.env
  };
}

export function planRunPackvcs(input: {
  bootstrap: RunBootstrap;
  hostMode: boolean;
  taskScratchDir: string;
  log: PackvcsRuntimeInput["log"];
}): PackvcsRuntime | null {
  const { packvcs, roots, snapshot } = input.bootstrap;
  if (!packvcs || input.hostMode || snapshot.task.read_only) return null;
  const unitRoot = resolveWorkspaceSandboxRoot(roots.workspaceRoot, roots.workspaceRootRelative === "");
  return createPackvcsRuntime({
    settings: packvcs,
    directory: path.join(unitRoot, ".meowbert", "packvcs"),
    taskScratchDir: input.taskScratchDir,
    log: input.log
  });
}
