import { runGit, type HistoryRepo } from "./git.js";
import { treeOf } from "./repo.js";

// Recreates a step with the same files, message and times on another parent (or none).
export async function recommit(repo: HistoryRepo, commit: string, parent: string | null): Promise<string> {
  const { stdout } = await runGit(repo, ["log", "-1", "--format=%aI%x00%cI%x00%B", commit]);
  const [authorDate = "", committerDate = "", ...message] = stdout.split("\0");
  const result = await runGit(repo, ["commit-tree", await treeOf(repo, commit), ...(parent ? ["-p", parent] : []), "-F", "-"], {
    input: message.join("\0").replace(/\n+$/, "\n"),
    env: { GIT_AUTHOR_DATE: authorDate, GIT_COMMITTER_DATE: committerDate }
  });
  return result.stdout.trim();
}

// Replays this repository's steps that the other history lacks on top of it, so a copy that
// moved on separately keeps both. The caller holds the repo lock.
export async function replayOnto(repo: HistoryRepo, base: string, head: string): Promise<void> {
  const { stdout } = await runGit(repo, ["rev-list", "--reverse", head, `^${base}`]);
  let parent = base;
  for (const commit of stdout.split("\n").filter(Boolean)) parent = await recommit(repo, commit, parent);
  await runGit(repo, ["update-ref", "refs/heads/main", parent, head]);
}
