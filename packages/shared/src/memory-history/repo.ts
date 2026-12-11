import fs from "node:fs/promises";
import path from "node:path";
import { EMPTY_TREE, runGit, type HistoryRepo } from "./git.js";
import { MEMORY_HISTORY_EXCLUDES } from "./paths.js";

const COMMIT_ID = /^[0-9a-f]{40}$/;

export async function hasHistoryRepo(repo: HistoryRepo): Promise<boolean> {
  return fs.stat(path.join(repo.gitDir, "HEAD")).then(() => true, () => false);
}

export async function ensureHistoryRepo(repo: HistoryRepo): Promise<void> {
  if (await hasHistoryRepo(repo)) return;
  await fs.mkdir(repo.gitDir, { recursive: true });
  await runGit(repo, ["init", "-q", "-b", "main"]);
  await runGit(repo, ["config", "core.bare", "false"]);
  await fs.mkdir(path.join(repo.gitDir, "info"), { recursive: true });
  await fs.writeFile(path.join(repo.gitDir, "info", "exclude"), `${MEMORY_HISTORY_EXCLUDES.join("\n")}\n`);
}

export async function headCommit(repo: HistoryRepo): Promise<string | null> {
  // git can't run in a repository that isn't there (yet).
  if (!(await hasHistoryRepo(repo))) return null;
  const result = await runGit(repo, ["rev-parse", "-q", "--verify", "refs/heads/main^{commit}"], { okCodes: [1] });
  return result.code === 0 ? result.stdout.trim() : null;
}

export async function treeOf(repo: HistoryRepo, commit: string): Promise<string> {
  return (await runGit(repo, ["rev-parse", `${commit}^{tree}`])).stdout.trim();
}

// The tree a step started from: its parent's, or nothing for the first step.
export function baseOf(parentId: string | null): string {
  return parentId ?? EMPTY_TREE;
}

// Whether the id names a step of this history. Ids come from requests, so check the shape first.
export async function isHistoryStep(repo: HistoryRepo, id: string): Promise<boolean> {
  if (!COMMIT_ID.test(id) || !(await headCommit(repo))) return false;
  const result = await runGit(repo, ["merge-base", "--is-ancestor", id, "refs/heads/main"], { okCodes: [1, 128] });
  return result.code === 0;
}

export async function readBlob(repo: HistoryRepo, revision: string, relativePath: string): Promise<string | null> {
  const result = await runGit(repo, ["cat-file", "blob", `${revision}:${relativePath}`], { okCodes: [128] });
  return result.code === 0 ? result.stdout : null;
}
