import { runGit, type HistoryRepo } from "./git.js";
import type { MemoryDiffLine, MemoryFileChange } from "./types.js";

const MAX_DIFF_LINES = 400;

export interface ChangedPath {
  path: string;
  status: "added" | "removed" | "edited";
}

// Paths that differ between two steps (or a step and the empty tree), as seen going from base to head.
export async function changedPaths(repo: HistoryRepo, base: string, head: string, pathspecs: string[]): Promise<ChangedPath[]> {
  const { stdout } = await runGit(repo, ["diff", "--name-status", "--no-renames", "-z", base, head, "--", ...pathspecs]);
  const parts = stdout.split("\0");
  const changes: ChangedPath[] = [];
  for (let index = 0; index + 1 < parts.length; index += 2) {
    const status = parts[index]!.startsWith("A") ? "added" : parts[index]!.startsWith("D") ? "removed" : "edited";
    changes.push({ path: parts[index + 1]!, status });
  }
  return changes;
}

export async function readFileChange(repo: HistoryRepo, base: string, head: string, change: ChangedPath): Promise<MemoryFileChange> {
  const { stdout } = await runGit(repo, ["--literal-pathspecs", "diff", "--no-renames", "--no-color", "-U3", base, head, "--", change.path]);
  const binary = /^Binary files .* differ$/m.test(stdout);
  const lines = binary ? [] : parseHunks(stdout);
  return { path: change.path, status: change.status, binary, lines: lines.slice(0, MAX_DIFF_LINES), truncated: lines.length > MAX_DIFF_LINES };
}

export function parseHunks(patch: string): MemoryDiffLine[] {
  const lines: MemoryDiffLine[] = [];
  let inHunk = false;
  for (const line of patch.replace(/\n$/, "").split("\n")) {
    if (line.startsWith("@@")) {
      inHunk = true;
      lines.push({ kind: "hunk", text: line });
    } else if (inHunk && !line.startsWith("\\")) {
      const kind = line.startsWith("+") ? "add" : line.startsWith("-") ? "del" : "context";
      lines.push({ kind, text: line.slice(1) });
    }
  }
  return lines;
}
