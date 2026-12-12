import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import {
  ensureHistoryRepo,
  GitError,
  hasStorageHistory,
  headCommit,
  replayOnto,
  runGit,
  withHistoryLock,
  type MemoryHistoryTarget
} from "@meowbert/shared/memory-history";
import { config } from "../../lib/config.js";
import { memoryHistoryContext } from "./context.js";

// A workspace's history lives with its files as a packvcs repository. The worker pushes each
// step there: over rclone where the backend names its remote (uploads confirmed, old pushes
// compacted), otherwise through the folder's path.
const run = promisify(execFile);
const REMOTE_TIMEOUT_MS = 20 * 60_000;
const FETCHED_REF = "refs/remotes/storage/main";

function packvcsEnv(): Record<string, string> {
  const home = path.join(memoryHistoryContext().dataDir, ".packvcs");
  return {
    PACKVCS_CONFIG_DIR: path.join(home, "config"),
    PACKVCS_STATE_DIR: path.join(home, "state"),
    PACKVCS_CACHE_DIR: path.join(home, "cache"),
    PACKVCS_CACHE_MAX_BYTES: String(256 * 1024 * 1024),
    ...(config.storage.rcloneConfigPath ? { RCLONE_CONFIG: config.storage.rcloneConfigPath } : {})
  };
}

// The folder is made through the mount first, so Drive never ends up with two of them. Any
// machine may compact: only the worker writes, and a redeploy must not lose that right.
async function createStorageRepo(target: MemoryHistoryTarget): Promise<void> {
  const url = target.remoteUrl!;
  await fs.mkdir(target.remoteDir!, { recursive: true });
  await run("packvcs", ["init", url, "--designated-compactors", "*"], { env: { ...process.env, ...packvcsEnv() }, timeout: REMOTE_TIMEOUT_MS });
  await runGit(target.repo, ["config", "meowbert.remote", url]);
}

async function ensureStorageRepo(target: MemoryHistoryTarget): Promise<void> {
  const known = await runGit(target.repo, ["config", "--get", "meowbert.remote"], { okCodes: [1] });
  if (known.stdout.trim() !== target.remoteUrl) await createStorageRepo(target);
}

const remoteGit = (target: MemoryHistoryTarget, args: string[]) =>
  runGit(target.repo, args, { env: packvcsEnv(), timeoutMs: REMOTE_TIMEOUT_MS });

// Returns false when storage holds no history yet.
async function fetchStorageHistory(target: MemoryHistoryTarget): Promise<boolean> {
  try {
    await remoteGit(target, ["fetch", "--no-tags", `packvcs::${target.remoteUrl}`, `+main:${FETCHED_REF}`]);
    return true;
  } catch (error) {
    if (error instanceof GitError && /couldn't find remote ref/i.test(error.stderr)) return false;
    throw error;
  }
}

// Fetches the working copy again from the history on storage. The caller holds the repo lock.
export async function restoreFromStorage(target: MemoryHistoryTarget): Promise<void> {
  await ensureHistoryRepo(target.repo);
  await ensureStorageRepo(target);
  if (await fetchStorageHistory(target)) await runGit(target.repo, ["update-ref", "refs/heads/main", FETCHED_REF]);
}

export async function copyHistoryToStorage(target: MemoryHistoryTarget, force: boolean): Promise<void> {
  if (!(await headCommit(target.repo))) return;
  await ensureStorageRepo(target);
  const push = () => remoteGit(target, ["push", "--quiet", ...(force ? ["--force"] : []), `packvcs::${target.remoteUrl}`, "main:main"]);
  try {
    await push();
  } catch (error) {
    // Tasks can write to the workspace, so one may have deleted the folder. The working copy
    // still has every step, and goes up again in full.
    if (!(await hasStorageHistory(target))) {
      console.warn(`[memory-history] History of workspace ${target.workspaceId} is gone from storage; uploading it again`);
      await createStorageRepo(target);
      return void await push();
    }
    if (!(error instanceof GitError) || !/rejected|non-fast-forward|fetch first/i.test(error.stderr)) throw error;
    if (!(await fetchStorageHistory(target))) throw error;
    await withHistoryLock(target.dir, "repo", async () => replayOnto(target.repo, FETCHED_REF, (await headCommit(target.repo))!));
    await push();
  }
}
