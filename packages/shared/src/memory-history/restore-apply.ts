import path from "node:path";
import { retireMemoryRecord, setMemoryRecord, type MemoryRecordsQuery } from "../memory-records-store.js";
import { ensureSandboxWritablePath } from "../sandbox-permissions.js";
import { runGit, type HistoryRepo } from "./git.js";
import type { MemoryRecordChange, MemoryRestoreFile } from "./types.js";

const RETIRED_REASON = "Restored an earlier version of Memory";

// Writes the planned files into .memory and makes them writable for task sandboxes again. The
// caller holds the Memory write lock so no task edit interleaves.
export async function applyRestoredFiles(repo: HistoryRepo, target: string, files: MemoryRestoreFile[]): Promise<void> {
  if (files.length === 0) return;
  await runGit(repo, ["--literal-pathspecs", "restore", `--source=${target}`, "--staged", "--worktree", "--pathspec-from-file=-", "--pathspec-file-nul"], {
    workTree: true,
    input: files.map((file) => file.path).join("\0")
  });
  for (const file of files) {
    if (file.action === "remove") continue;
    await ensureSandboxWritablePath({ rootPath: repo.workTree!, targetPath: path.join(repo.workTree!, file.path) });
  }
}

// Applies record changes as new versions, in the caller's transaction. Retirements run first so a
// full scope has room for the records coming back.
export async function applyRestoredRecords(db: MemoryRecordsQuery, workspaceId: string, changes: MemoryRecordChange[]): Promise<void> {
  const ordered = [...changes].sort((left, right) => Number(left.after !== null) - Number(right.after !== null));
  for (const change of ordered) {
    const target = { workspaceId, scope: change.scope, projectId: change.projectId, taskId: null };
    if (!change.after) {
      await retireMemoryRecord(db, target, change.key, RETIRED_REASON);
      continue;
    }
    await setMemoryRecord(db, target, {
      key: change.key,
      value: change.after.value,
      pinned: change.after.pinned,
      source: change.after.source,
      // An empty link removes one; null would keep the current link.
      link: change.after.link ?? "",
      owner: null
    });
  }
}
