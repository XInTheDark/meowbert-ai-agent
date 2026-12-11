import fs from "node:fs/promises";
import path from "node:path";
import { EMPTY_TREE, runGit, type HistoryRepo } from "./git.js";
import { formatStepMessage, type HistoryStepMeta } from "./message.js";
import { MEMORY_HISTORY_MAX_FILE_BYTES } from "./paths.js";
import { headCommit, treeOf } from "./repo.js";

// Records the current Memory files and records snapshot as a new step. Returns null when nothing
// changed since the last one. The caller holds the repo lock.
export async function commitMemoryState(repo: HistoryRepo, records: Map<string, string>, meta: HistoryStepMeta): Promise<string | null> {
  if (repo.workTree) await stageWorkTree(repo);
  else await runGit(repo, ["read-tree", "--empty"]);
  await stageRecords(repo, records);
  const tree = (await runGit(repo, ["write-tree"])).stdout.trim();
  const head = await headCommit(repo);
  if (head ? (await treeOf(repo, head)) === tree : tree === EMPTY_TREE) return null;
  const commit = (await runGit(repo, ["commit-tree", tree, ...(head ? ["-p", head] : []), "-F", "-"], {
    input: formatStepMessage(meta)
  })).stdout.trim();
  await runGit(repo, ["update-ref", "refs/heads/main", commit, ...(head ? [head] : [])]);
  return commit;
}

// git compares size and time against its index, so unchanged files are not read again.
async function stageWorkTree(repo: HistoryRepo): Promise<void> {
  const oversized = await findOversizedChanges(repo);
  const pathspecs = [".", ...oversized.map((file) => `:(exclude,literal)${file}`)];
  await runGit(repo, ["add", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    workTree: true,
    input: pathspecs.join("\0")
  });
}

// Large files stay out of history (and are never restored); only changed files need a look.
async function findOversizedChanges(repo: HistoryRepo): Promise<string[]> {
  const { stdout } = await runGit(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], { workTree: true });
  const oversized: string[] = [];
  for (const entry of stdout.split("\0")) {
    if (entry.length < 4 || entry[1] === "D") continue;
    const file = entry.slice(3);
    const stats = await fs.lstat(path.join(repo.workTree!, file)).catch(() => null);
    if (stats?.isFile() && stats.size > MEMORY_HISTORY_MAX_FILE_BYTES) oversized.push(file);
  }
  return oversized;
}

// Records go straight into the index; git add -A dropped their last versions, so add them back.
async function stageRecords(repo: HistoryRepo, records: Map<string, string>): Promise<void> {
  const entries: string[] = [];
  for (const [file, content] of records) {
    const blob = (await runGit(repo, ["hash-object", "-w", "--stdin"], { input: content })).stdout.trim();
    entries.push(`100644 blob ${blob}\t${file}`);
  }
  if (entries.length > 0) await runGit(repo, ["update-index", "--index-info"], { input: `${entries.join("\n")}\n` });
}
