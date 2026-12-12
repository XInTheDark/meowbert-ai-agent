import { setTimeout as sleep } from "node:timers/promises";
import {
  hasHistoryRepo,
  hasStorageHistory,
  markHistoryPush,
  markWorkingCopyUsed,
  type MemoryHistoryTarget
} from "@meowbert/shared/memory-history";
import { memoryHistoryContext, memoryHistoryError, requireMemoryHistoryTarget } from "./context.js";
import { announceMemoryHistory } from "./announce.js";

const FETCH_WAIT_MS = 45_000;
const POLL_MS = 500;

// The server drops the working copy of an idle workspace. Only the worker can fetch it again
// from storage, so ask it to and wait. Returns false when it didn't arrive in time.
export async function ensureWorkingCopy(target: MemoryHistoryTarget): Promise<boolean> {
  await markWorkingCopyUsed(target.dir);
  if (await hasHistoryRepo(target.repo) || !(await hasStorageHistory(target))) return true;
  await markHistoryPush(memoryHistoryContext().db, target.workspaceId);
  announceMemoryHistory(target.workspaceId);
  const deadline = performance.now() + FETCH_WAIT_MS;
  while (performance.now() < deadline) {
    await sleep(POLL_MS);
    if (await hasHistoryRepo(target.repo)) return true;
  }
  return false;
}

// For reading or restoring history: the workspace's target with its working copy in place.
export async function openMemoryHistory(workspaceId: string): Promise<MemoryHistoryTarget> {
  const target = await requireMemoryHistoryTarget(workspaceId);
  if (!(await ensureWorkingCopy(target))) {
    throw memoryHistoryError("History is still being fetched from storage. Try again in a moment.", 503);
  }
  return target;
}
