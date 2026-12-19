import fs from "node:fs/promises";
import path from "node:path";
import { EMPTY_TREE, GitError, runGit, type HistoryRepo } from "./git.js";
import { formatStepMessage, type HistoryStepMeta } from "./message.js";
import { isRecordsPath, MEMORY_HISTORY_MAX_FILE_BYTES, MEMORY_HISTORY_RECORDS_DIR } from "./paths.js";
import { headCommit, treeOf } from "./repo.js";

export interface CommittedMemoryState {
  // The new step, or null when nothing changed since the last one.
  commit: string | null;
  // Files in the Memory folder that are too large for history, as paths inside it.
  oversized: string[];
}

// Records the current Memory files and records snapshot as a new step. The caller holds the repo lock.
export async function commitMemoryState(repo: HistoryRepo, records: Map<string, string>, meta: HistoryStepMeta): Promise<CommittedMemoryState> {
  let oversized: string[] = [];
  if (repo.workTree) oversized = await stageWorkTree(repo);
  else await runGit(repo, ["read-tree", "--empty"]);
  await stageRecords(repo, records);
  const tree = (await runGit(repo, ["write-tree"])).stdout.trim();
  const head = await headCommit(repo);
  if (head ? (await treeOf(repo, head)) === tree : tree === EMPTY_TREE) return { commit: null, oversized };
  const commit = (await runGit(repo, ["commit-tree", tree, ...(head ? ["-p", head] : []), "-F", "-"], {
    input: formatStepMessage(meta)
  })).stdout.trim();
  await runGit(repo, ["update-ref", "refs/heads/main", commit, ...(head ? [head] : [])]);
  return { commit, oversized };
}

const MAX_STAGE_RETRIES = 2;

// The folder can be on network storage, where looking at every file is slow, so it is gone over
// once: git status finds what changed (it compares size and time against its index, so unchanged
// files are not read), and only those paths are staged.
async function stageWorkTree(repo: HistoryRepo): Promise<string[]> {
  const { stdout } = await runGit(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], { workTree: true });
  const oversized: string[] = [];
  const changed: string[] = [];
  const untracked = new Set<string>();
  for (const entry of stdout.split("\0")) {
    // The second column is the folder's state; a blank one is a file already staged as it is.
    if (entry.length < 4 || entry[1] === " ") continue;
    const file = entry.slice(3);
    // Records are never files in the folder, so git reports every one of them as deleted.
    if (isRecordsPath(file)) continue;
    if (entry[1] === "D") {
      changed.push(file);
      continue;
    }
    const stats = await lstatWorkFile(repo, file);
    if (!stats) {
      // A tracked file that vanished since status is staged as deleted; an untracked temp file is gone.
      if (entry[1] !== "?") changed.push(file);
      continue;
    }
    if (stats.isFile() && stats.size > MEMORY_HISTORY_MAX_FILE_BYTES) {
      oversized.push(file);
    } else {
      changed.push(file);
      if (entry[1] === "?") untracked.add(file);
    }
  }
  await stageChangedPaths(repo, changed, untracked);
  return oversized;
}

// Large files stay out of history (and are never restored).
async function lstatWorkFile(repo: HistoryRepo, file: string) {
  return fs.lstat(path.join(repo.workTree!, file)).catch(() => null);
}

// Untracked temp files written by a concurrent task can disappear between status and add. Dropping
// those that vanished avoids failing the save without walking the folder again.
async function stageChangedPaths(repo: HistoryRepo, changed: string[], untracked: Set<string>): Promise<void> {
  let remaining = changed;
  for (let attempt = 0; attempt <= MAX_STAGE_RETRIES && remaining.length > 0; attempt += 1) {
    try {
      await runGit(repo, ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], {
        workTree: true,
        input: remaining.map((file) => `:(literal)${file}`).join("\0")
      });
      return;
    } catch (error) {
      if (attempt === MAX_STAGE_RETRIES || untracked.size === 0 || !(error instanceof GitError) || !/did not match any files/i.test(error.stderr)) {
        throw error;
      }
      const next: string[] = [];
      let dropped = false;
      for (const file of remaining) {
        if (untracked.has(file) && !(await lstatWorkFile(repo, file))) {
          untracked.delete(file);
          dropped = true;
          continue;
        }
        next.push(file);
      }
      if (!dropped) throw error;
      remaining = next;
    }
  }
}

// Records go straight into the index, replacing the ones of the last step.
async function stageRecords(repo: HistoryRepo, records: Map<string, string>): Promise<void> {
  const { stdout } = await runGit(repo, ["ls-files", "-z", "--", MEMORY_HISTORY_RECORDS_DIR]);
  const retired = stdout.split("\0").filter((file) => file.length > 0 && !records.has(file));
  if (retired.length > 0) await runGit(repo, ["update-index", "--force-remove", "-z", "--stdin"], { input: retired.join("\0") });
  const entries: string[] = [];
  for (const [file, content] of records) {
    const blob = (await runGit(repo, ["hash-object", "-w", "--stdin"], { input: content })).stdout.trim();
    entries.push(`100644 blob ${blob}\t${file}`);
  }
  if (entries.length > 0) await runGit(repo, ["update-index", "--index-info"], { input: `${entries.join("\n")}\n` });
}
