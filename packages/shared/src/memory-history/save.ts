import fs from "node:fs/promises";
import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { commitMemoryState } from "./commit.js";
import type { MemoryHistoryTarget } from "./location.js";
import { withHistoryLock } from "./lock.js";
import type { HistoryStepMeta } from "./message.js";
import { markHistoryPush } from "./pending.js";
import { loadRecordsSnapshot } from "./records-snapshot.js";
import { ensureHistoryRepo, hasHistoryRepo } from "./repo.js";
import { hasStorageHistory, markWorkingCopyUsed } from "./working-copy.js";

export interface SaveHistoryInput {
  db: MemoryRecordsQuery;
  target: MemoryHistoryTarget;
  meta: HistoryStepMeta;
  // Fetches the working copy again from the history on storage; only the worker can.
  restoreFromStorage?: (target: MemoryHistoryTarget) => Promise<void>;
}

// deferred: the working copy is gone and only the worker can fetch it again.
// oversized: files in the Memory folder that history leaves out for their size, as paths inside it.
export type SaveHistoryResult =
  | { status: "saved"; commit: string; oversized: string[] }
  | { status: "unchanged"; oversized: string[] }
  | { status: "deferred" };

export async function saveMemoryHistory(input: SaveHistoryInput): Promise<SaveHistoryResult> {
  return withHistoryLock(input.target.dir, "repo", () => saveMemoryHistoryLocked(input));
}

export async function saveMemoryHistoryLocked(input: SaveHistoryInput): Promise<SaveHistoryResult> {
  const { db, target } = input;
  if (!(await prepareRepo(input))) {
    await markHistoryPush(db, target.workspaceId);
    return { status: "deferred" };
  }
  await markWorkingCopyUsed(target.dir);
  if (target.repo.workTree) await fs.mkdir(target.repo.workTree, { recursive: true });
  const { commit, oversized } = await commitMemoryState(target.repo, await loadRecordsSnapshot(db, target.workspaceId), input.meta);
  if (!commit) return { status: "unchanged", oversized };
  if (target.remoteUrl) await markHistoryPush(db, target.workspaceId);
  return { status: "saved", commit, oversized };
}

// A new repository would clash with history already on storage, so that one is fetched first.
async function prepareRepo(input: SaveHistoryInput): Promise<boolean> {
  const { target } = input;
  if (await hasHistoryRepo(target.repo)) return true;
  if (!(await hasStorageHistory(target))) {
    await ensureHistoryRepo(target.repo);
    return true;
  }
  if (!input.restoreFromStorage) return false;
  await input.restoreFromStorage(target);
  return true;
}
