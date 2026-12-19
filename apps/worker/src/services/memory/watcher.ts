import path from "node:path";
import chokidar, { type FSWatcher } from "chokidar";
import type { Connection } from "@lancedb/lancedb";
import { historyIndexSource, type SavedMemoryHistory } from "./history-source.js";
import { scanMemoryFiles } from "./indexing.js";
import {
  MEMORY_INDEX_DEBOUNCE_MS,
  createMemorySyncStatus,
  ensureWorkspaceMemoryDir,
  getWorkspaceMemoryPaths,
  readPersistedStatus,
  writeMemorySyncStatus,
  type MemoryIndexSource,
  type MemorySyncStatus,
  type WorkspaceMemoryPaths
} from "./shared.js";
import { closeMemoryWriteLockPool, openMemoryConnection } from "./storage.js";
import { syncMemoryIndex } from "./sync.js";

// Decides when a workspace's index is synced, and keeps its syncs one at a time.
//
// A workspace with Memory history is synced after each history save, from what the save recorded,
// and nothing watches its folder. A workspace without history has a file watcher instead, and
// each sync scans the folder.

interface WorkspaceMemoryEntry {
  workspaceRoot: string;
  paths: WorkspaceMemoryPaths;
  // Open while the folder is watched; a history sync opens its own.
  connection: Connection | null;
  watcher: FSWatcher | null;
  // Starting and stopping the watcher, one at a time.
  lifecycle: Promise<void>;
  syncPromise: Promise<void>;
  latestSync: Promise<void>;
  activeSyncs: number;
  boundedSync: Promise<void> | null;
  debounceTimer: NodeJS.Timeout | null;
  lastOptimizeAtMs: number;
  stopped: boolean;
}

const entries = new Map<string, WorkspaceMemoryEntry>();

function createEntry(resolvedWorkspaceRoot: string): WorkspaceMemoryEntry {
  return {
    workspaceRoot: resolvedWorkspaceRoot,
    paths: getWorkspaceMemoryPaths(resolvedWorkspaceRoot),
    connection: null,
    watcher: null,
    lifecycle: Promise.resolve(),
    syncPromise: Promise.resolve(),
    latestSync: Promise.resolve(),
    activeSyncs: 0,
    boundedSync: null,
    debounceTimer: null,
    lastOptimizeAtMs: 0,
    stopped: false
  };
}

function getOrCreateEntry(workspaceRoot: string): WorkspaceMemoryEntry {
  const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
  const existing = entries.get(resolvedWorkspaceRoot);
  if (existing) {
    return existing;
  }

  const entry = createEntry(resolvedWorkspaceRoot);
  entries.set(resolvedWorkspaceRoot, entry);
  return entry;
}

function scanSource(entry: WorkspaceMemoryEntry): MemoryIndexSource {
  return async ({ manifest }) => ({ files: await scanMemoryFiles(entry.paths.memoryDir, manifest?.files) });
}

function queueSync(entry: WorkspaceMemoryEntry, source: MemoryIndexSource = scanSource(entry)): Promise<void> {
  entry.activeSyncs += 1;
  entry.syncPromise = entry.syncPromise.catch(() => undefined).then(async () => {
    if (entry.stopped) {
      return;
    }
    await syncMemoryIndex(entry, source);
  }).finally(() => {
    entry.activeSyncs -= 1;
  });
  entry.latestSync = entry.syncPromise;

  return entry.syncPromise;
}

function onLifecycle(entry: WorkspaceMemoryEntry, step: () => Promise<void>): Promise<void> {
  const run = entry.lifecycle.then(step);
  entry.lifecycle = run.catch(() => undefined);
  return run;
}

function clearDebounce(entry: WorkspaceMemoryEntry): void {
  if (entry.debounceTimer) {
    clearTimeout(entry.debounceTimer);
    entry.debounceTimer = null;
  }
}

function scheduleSync(entry: WorkspaceMemoryEntry): void {
  clearDebounce(entry);
  entry.debounceTimer = setTimeout(() => {
    entry.debounceTimer = null;
    void queueSync(entry);
  }, MEMORY_INDEX_DEBOUNCE_MS);
}

async function reportWatcherError(entry: WorkspaceMemoryEntry, detail: string, error: unknown): Promise<string> {
  const message = error instanceof Error ? error.message : String(error);
  await writeMemorySyncStatus(entry.paths, createMemorySyncStatus({
    state: "error",
    searchTarget: "none",
    detail,
    error: message,
    lastStartedAt: null,
    lastSuccessfulAt: (await readPersistedStatus(entry.paths))?.last_successful_at ?? null
  }));
  return message;
}

function attachWatcherEventHandlers(entry: WorkspaceMemoryEntry, watcher: FSWatcher): void {
  const handleFsEvent = (): void => scheduleSync(entry);
  watcher
    .on("add", handleFsEvent)
    .on("change", handleFsEvent)
    .on("unlink", handleFsEvent)
    .on("addDir", handleFsEvent)
    .on("unlinkDir", handleFsEvent)
    .on("error", (error) => void reportWatcherError(entry, "Workspace Memory watcher failed.", error));
}

// Starts watching the folder and queues a first sync. Does nothing while it is already watched.
function startFileWatcher(entry: WorkspaceMemoryEntry): Promise<void> {
  return onLifecycle(entry, async () => {
    if (entry.watcher || entry.stopped) {
      return;
    }
    await ensureWorkspaceMemoryDir(entry.workspaceRoot);
    entry.connection = await openMemoryConnection(entry.paths);
    entry.watcher = chokidar.watch(entry.paths.memoryDir, {
      ignoreInitial: true,
      persistent: true,
      awaitWriteFinish: {
        stabilityThreshold: 300,
        pollInterval: 100
      }
    });
    attachWatcherEventHandlers(entry, entry.watcher);
    void queueSync(entry);
  });
}

// Stops watching, for a workspace whose syncs now come from Memory history. The connection is
// closed behind any sync still using it. Does nothing while the folder is not watched.
function stopFileWatcher(entry: WorkspaceMemoryEntry): Promise<void> {
  return onLifecycle(entry, async () => {
    if (!entry.watcher) {
      return;
    }
    clearDebounce(entry);
    await entry.watcher.close().catch(() => undefined);
    entry.watcher = null;
    entry.syncPromise = entry.syncPromise.catch(() => undefined).then(() => {
      entry.connection?.close();
      entry.connection = null;
    });
    await entry.syncPromise;
  });
}

// For a workspace without Memory history.
export function ensureWorkspaceMemoryWatcher(workspaceRoot: string): void {
  const entry = getOrCreateEntry(workspaceRoot);
  void startFileWatcher(entry).catch(async (error) => {
    const message = await reportWatcherError(entry, "Workspace Memory initialization failed.", error);
    console.warn(`[memory] Failed to initialize workspace Memory watcher for ${workspaceRoot}: ${message}`);
  });
}

// Scans the folder and syncs, watching it from then on.
export async function syncWorkspaceMemoryNow(workspaceRoot: string): Promise<void> {
  const entry = getOrCreateEntry(workspaceRoot);
  await startFileWatcher(entry);
  await queueSync(entry);
}

// Syncs from what a Memory history save recorded, without going over the folder.
export function syncWorkspaceMemoryFromHistory(workspaceRoot: string, saved: SavedMemoryHistory): Promise<void> {
  const entry = getOrCreateEntry(workspaceRoot);
  entry.activeSyncs += 1;
  const run = (async () => {
    try {
      await stopFileWatcher(entry);
      await queueSync(entry, historyIndexSource({ ...saved, memoryDir: entry.paths.memoryDir }));
    } finally {
      entry.activeSyncs -= 1;
    }
  })();
  entry.latestSync = run;
  return run;
}

// Longest a caller that needs an answer now waits for a sync. A small Memory syncs well inside it.
// A first index or a re-embed of a large Memory can take many minutes, and keeps running in the
// background after the wait ends.
export const MEMORY_SYNC_WAIT_MS = 5_000;

// Runs a sync and waits for it only up to `waitMs`. Returns whether it finished in that time.
// Calls made while one is still running share it instead of starting another behind it.
export async function awaitMemorySyncWithin(
  workspaceRoot: string,
  sync: () => Promise<void>,
  waitMs: number = MEMORY_SYNC_WAIT_MS
): Promise<boolean> {
  const entry = getOrCreateEntry(workspaceRoot);
  let waitOn = entry.boundedSync ?? (entry.activeSyncs > 0 ? entry.latestSync : null);
  if (!waitOn) {
    const running = sync().finally(() => {
      if (entry.boundedSync === running) {
        entry.boundedSync = null;
      }
    });
    // A failed sync is recorded in the status file, which is what callers report.
    running.catch(() => undefined);
    entry.boundedSync = running;
    waitOn = running;
  }

  let timer: NodeJS.Timeout | null = null;
  const timedOut = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), waitMs);
  });
  try {
    return await Promise.race([waitOn.then(() => true, () => true), timedOut]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

// One-off scan and sync for bulk jobs such as a full re-index. It shares a live entry's queue so
// syncs stay serialized, but never starts a file watcher of its own.
export async function syncWorkspaceMemoryOnce(workspaceRoot: string): Promise<MemorySyncStatus | null> {
  const resolvedWorkspaceRoot = path.resolve(workspaceRoot);
  const entry = entries.get(resolvedWorkspaceRoot) ?? createEntry(resolvedWorkspaceRoot);
  await queueSync(entry);
  return readPersistedStatus(entry.paths);
}

export async function stopWorkspaceMemoryWatchers(): Promise<void> {
  const stopping = [...entries.values()];
  entries.clear();

  await Promise.all(stopping.map(async (entry) => {
    entry.stopped = true;
    clearDebounce(entry);
    await entry.lifecycle;
    await entry.watcher?.close().catch(() => undefined);
    entry.watcher = null;
    await entry.syncPromise.catch(() => undefined);
    entry.connection?.close();
    entry.connection = null;
  }));
  await closeMemoryWriteLockPool();
}
