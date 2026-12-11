import fs from "node:fs/promises";
import path from "node:path";
import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { commitMemoryState } from "./commit.js";
import type { MemoryHistoryTarget } from "./location.js";
import { withHistoryLock } from "./lock.js";
import type { HistoryStepMeta } from "./message.js";
import { markHistoryPush } from "./pending.js";
import { loadRecordsSnapshot } from "./records-snapshot.js";
import { ensureHistoryRepo, hasHistoryRepo } from "./repo.js";

export interface SaveHistoryInput {
  db: MemoryRecordsQuery;
  target: MemoryHistoryTarget;
  meta: HistoryStepMeta;
  // Recreates a lost server repository from the copy on storage; only the worker can.
  restoreFromStorage?: (target: MemoryHistoryTarget) => Promise<void>;
}

// deferred: the server repository was lost and only the worker can bring it back.
export type SaveHistoryResult = { status: "saved"; commit: string } | { status: "unchanged" } | { status: "deferred" };

export async function saveMemoryHistory(input: SaveHistoryInput): Promise<SaveHistoryResult> {
  return withHistoryLock(input.target.dir, "repo", () => saveMemoryHistoryLocked(input));
}

export async function saveMemoryHistoryLocked(input: SaveHistoryInput): Promise<SaveHistoryResult> {
  const { db, target } = input;
  if (!(await prepareRepo(input))) {
    await markHistoryPush(db, target.workspaceId);
    return { status: "deferred" };
  }
  if (target.repo.workTree) await fs.mkdir(target.repo.workTree, { recursive: true });
  const commit = await commitMemoryState(target.repo, await loadRecordsSnapshot(db, target.workspaceId), input.meta);
  if (!commit) return { status: "unchanged" };
  if (target.remoteUrl) await markHistoryPush(db, target.workspaceId);
  return { status: "saved", commit };
}

// A new repository would clash with history already on storage, so that one is fetched first.
// A packvcs repository has a config.toml; an empty folder is not history.
async function prepareRepo(input: SaveHistoryInput): Promise<boolean> {
  const { target } = input;
  if (await hasHistoryRepo(target.repo)) return true;
  const onStorage = target.remoteDir
    ? await fs.stat(path.join(target.remoteDir, "config.toml")).then(() => true, () => false)
    : false;
  if (!onStorage) {
    await ensureHistoryRepo(target.repo);
    return true;
  }
  if (!input.restoreFromStorage) return false;
  await input.restoreFromStorage(target);
  return true;
}
