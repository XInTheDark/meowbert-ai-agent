import { EMPTY_TREE, runGit, runGitBuffer, type HistoryRepo } from "./git.js";
import { isMemoryHistoryExcluded, isRecordsPath } from "./paths.js";
import { hasHistoryRepo, headCommit, treeOf } from "./repo.js";

// Reading the latest step from the working copy, which is on the server's own disk, tells what
// Memory holds without going over the Memory folder on storage.
export interface HistoryFile {
  // Inside the Memory folder.
  path: string;
  // git's id of the content: the same content always has the same id.
  blob: string;
  sizeBytes: number;
}

export interface HistoryFiles {
  // Identifies the whole listing: unchanged files and records give the same tree.
  tree: string;
  files: HistoryFile[];
}

// Identifies the latest step's tree without listing its files. Fails when the working copy itself
// is gone (for example, history was cleared), so callers never mistake a missing repo for empty Memory.
export async function historyTree(repo: HistoryRepo): Promise<string> {
  if (!(await hasHistoryRepo(repo))) {
    throw new Error(`Memory history working copy is missing at ${repo.gitDir}.`);
  }
  const head = await headCommit(repo);
  return head ? treeOf(repo, head) : EMPTY_TREE;
}

// The Memory files of the latest step. Records, and anything history is set to leave out, are skipped.
export async function listHistoryFiles(repo: HistoryRepo, knownTree?: string): Promise<HistoryFiles> {
  const tree = knownTree ?? await historyTree(repo);
  if (tree === EMPTY_TREE) return { tree: EMPTY_TREE, files: [] };
  const { stdout } = await runGit(repo, ["ls-tree", "-r", "-z", "--long", tree]);
  const files: HistoryFile[] = [];
  for (const entry of stdout.split("\0")) {
    const tab = entry.indexOf("\t");
    if (tab < 0) continue;
    const [mode, type, blob, size] = entry.slice(0, tab).split(/ +/);
    const file = entry.slice(tab + 1);
    // Mode 100xxx is a regular file; links and nested repositories have no text to read.
    if (type !== "blob" || !mode?.startsWith("100") || !blob || isRecordsPath(file) || isMemoryHistoryExcluded(file)) continue;
    files.push({ path: file, blob, sizeBytes: Number(size) || 0 });
  }
  return { tree, files };
}

// The contents of the given files, by blob id. Ids git does not have are left out.
export async function readHistoryBlobs(repo: HistoryRepo, blobs: string[]): Promise<Map<string, Buffer>> {
  const contents = new Map<string, Buffer>();
  if (blobs.length === 0) return contents;
  const output = await runGitBuffer(repo, ["cat-file", "--batch"], { input: `${blobs.join("\n")}\n` });
  let offset = 0;
  while (offset < output.length) {
    const lineEnd = output.indexOf(10, offset);
    if (lineEnd < 0) break;
    const [blob, type, size] = output.toString("utf8", offset, lineEnd).split(" ");
    offset = lineEnd + 1;
    // A missing object has a header line and no content.
    if (type === "missing" || size === undefined) continue;
    const length = Number(size);
    if (type === "blob" && blob) contents.set(blob, output.subarray(offset, offset + length));
    offset += length + 1;
  }
  return contents;
}
