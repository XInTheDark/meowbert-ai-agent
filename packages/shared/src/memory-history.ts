// Server-side Memory history: used by the API and the worker.
export * from "./memory-history/types.js";
export * from "./memory-history/paths.js";
export { runGit, GitError, type HistoryRepo } from "./memory-history/git.js";
export { historyTree, listHistoryFiles, readHistoryBlobs, type HistoryFile, type HistoryFiles } from "./memory-history/files.js";
export { withHistoryLock, isLockedError } from "./memory-history/lock.js";
export { ensureHistoryRepo, hasHistoryRepo, headCommit, isHistoryStep } from "./memory-history/repo.js";
export { formatStepMessage, parseStepMessage, type HistoryStepMeta } from "./memory-history/message.js";
export { resolveMemoryHistoryTarget, resolveMemoryHistoryDataDir, resolveHistoryRemote, historyRemoteCompacts, backendRoot, type MemoryHistoryTarget, type MemoryHistoryContext, type MemoryHistoryUnavailable, type MemoryHistoryResolution } from "./memory-history/location.js";
export { saveMemoryHistory, saveMemoryHistoryLocked, type SaveHistoryInput, type SaveHistoryResult } from "./memory-history/save.js";
export { listHistorySteps, lastChangesByPath, type ListStepsInput } from "./memory-history/log.js";
export { readHistoryStep } from "./memory-history/step-detail.js";
export { planRestore, type RestoreChanges, type RestorePlanInput } from "./memory-history/restore-plan.js";
export { applyRestoredFiles, applyRestoredRecords } from "./memory-history/restore-apply.js";
export { trimHistory, type TrimLimits } from "./memory-history/trim.js";
export { replayOnto } from "./memory-history/replay.js";
export { isOnRcloneMount } from "./memory-history/rclone-mount.js";
export { hasStorageHistory, markWorkingCopyUsed, workingCopyLastUsed, MEMORY_HISTORY_WORKING_COPY_IDLE_DAYS } from "./memory-history/working-copy.js";
export {
  markHistoryPush,
  listDueHistoryPushes,
  finishHistoryPush,
  deferHistoryPush,
  dropHistoryPush,
  hasPendingHistoryPush,
  MEMORY_HISTORY_EVENT_CHANNEL,
  type PendingHistoryPush
} from "./memory-history/pending.js";
export { readMemoryHistoryEnabled, setMemoryHistoryEnabled } from "./memory-history/settings.js";
