import fsPromises from "node:fs/promises";
import type { Connection, Table } from "@lancedb/lancedb";
import { resolveMemoryEmbeddingConfig } from "./embedding-config.js";
import { buildIndexRows, diffTrackedFiles } from "./indexing.js";
import {
  LEGACY_MEMORY_TABLE_NAMES,
  MEMORY_TABLE_NAME,
  createMemorySyncStatus,
  nowIso,
  readMemoryManifest,
  readPersistedStatus,
  refreshMemoryManifest,
  writeMemoryManifest,
  writeMemorySyncStatus,
  type MemoryIndexSnapshot,
  type MemoryIndexSource,
  type MemoryManifest,
  type MemoryTrackedFile,
  type ResolvedMemoryEmbeddingConfig,
  type WorkspaceMemoryPaths
} from "./shared.js";
import {
  assertVectorDimensionsMatch,
  buildRelativePathPredicate,
  ensureTableIndices,
  maybeOptimizeTable,
  openMemoryConnection,
  openMemoryTable,
  withWorkspaceMemoryWriteLock
} from "./storage.js";

// Brings one workspace's search index in line with what a source says Memory holds. Where the
// files come from (a scan of the folder, or Memory history) is the source's business.

// The index a sync writes to. A caller that keeps a connection open lends it; otherwise one is
// opened for the sync.
export interface MemoryIndexTarget {
  workspaceRoot: string;
  paths: WorkspaceMemoryPaths;
  connection: Connection | null;
  lastOptimizeAtMs: number;
}

interface SyncStep {
  target: MemoryIndexTarget;
  connection: Connection;
  startedAt: string;
  snapshot: MemoryIndexSnapshot;
  embeddingConfig: ResolvedMemoryEmbeddingConfig;
}

async function persistReadyStatus(target: MemoryIndexTarget, startedAt: string, searchTarget: "lancedb" | "none"): Promise<void> {
  await writeMemorySyncStatus(target.paths, createMemorySyncStatus({
    state: "ready",
    searchTarget,
    detail: searchTarget === "none" ? "Memory is empty." : null,
    lastStartedAt: startedAt,
    lastSuccessfulAt: nowIso()
  }));
}

async function handleEmptyMemory(step: SyncStep, manifest: MemoryManifest | null): Promise<void> {
  const table = await openMemoryTable(step.connection);
  if (table) {
    await step.connection.dropTable(MEMORY_TABLE_NAME).catch(() => undefined);
  }
  // Keep an empty manifest so source_tree, ignored_blobs, and embedding_config_hash survive.
  if (manifest) {
    await refreshMemoryManifest(step.target.paths, manifest, step.snapshot, step.embeddingConfig.configHash);
  } else {
    await writeMemoryManifest(step.target.paths, step.snapshot, step.embeddingConfig.configHash);
  }
  await persistReadyStatus(step.target, step.startedAt, "none");
}

async function rebuildMemoryIndex(step: SyncStep): Promise<void> {
  // Embed first: a provider that fails leaves the index that was there searchable.
  const rows = await buildIndexRows(step.snapshot.files, step.embeddingConfig, step.snapshot.readText);
  for (const tableName of [MEMORY_TABLE_NAME, ...LEGACY_MEMORY_TABLE_NAMES]) {
    await step.connection.dropTable(tableName).catch(() => undefined);
  }

  let table: Table | null = null;
  if (rows.length > 0) {
    table = await step.connection.createTable(MEMORY_TABLE_NAME, rows, { mode: "create", existOk: false });
    await ensureTableIndices(table);
    await maybeOptimizeTable(step.target, table);
  }
  await writeMemoryManifest(step.target.paths, step.snapshot, step.embeddingConfig.configHash);
  await persistReadyStatus(step.target, step.startedAt, table ? "lancedb" : "none");
}

async function applyIncrementalMemoryChanges(step: SyncStep & {
  table: Table;
  changedFiles: MemoryTrackedFile[];
  removedPaths: string[];
}): Promise<void> {
  // Embed and check before deleting, so a rejected batch leaves the old rows searchable.
  const rowsToAdd = step.changedFiles.length > 0
    ? await buildIndexRows(step.changedFiles, step.embeddingConfig, step.snapshot.readText)
    : [];
  if (rowsToAdd.length > 0) {
    await assertVectorDimensionsMatch(step.table, rowsToAdd[0].vector.length);
  }

  if (step.removedPaths.length > 0) {
    await step.table.delete(buildRelativePathPredicate(step.removedPaths));
  }

  if (rowsToAdd.length > 0) {
    await step.table.add(rowsToAdd);
    await ensureTableIndices(step.table);
    await maybeOptimizeTable(step.target, step.table);
  }

  await writeMemoryManifest(step.target.paths, step.snapshot, step.embeddingConfig.configHash);
  await persistReadyStatus(step.target, step.startedAt, "lancedb");
}

async function applySnapshot(step: SyncStep, table: Table | null, manifest: MemoryManifest | null): Promise<void> {
  if (step.snapshot.files.length === 0) {
    await handleEmptyMemory(step, manifest);
    return;
  }

  if (!table || !manifest || manifest.embedding_config_hash !== step.embeddingConfig.configHash) {
    await rebuildMemoryIndex(step);
    return;
  }

  const changes = diffTrackedFiles(manifest.files, step.snapshot.files);
  if (changes.added.length === 0 && changes.modified.length === 0 && changes.removed.length === 0) {
    await refreshMemoryManifest(step.target.paths, manifest, step.snapshot, step.embeddingConfig.configHash);
    await persistReadyStatus(step.target, step.startedAt, "lancedb");
    return;
  }

  await applyIncrementalMemoryChanges({
    ...step,
    table,
    changedFiles: [...changes.added, ...changes.modified],
    removedPaths: [...changes.removed, ...changes.modified.map((file) => file.relativePath)]
  });
}

async function syncWithinLock(target: MemoryIndexTarget, source: MemoryIndexSource, startedAt: string): Promise<void> {
  const manifest = await readMemoryManifest(target.paths);
  const embeddingConfig = await resolveMemoryEmbeddingConfig();
  const lent = target.connection;
  const connection = lent ?? await openMemoryConnection(target.paths);

  try {
    const table = await openMemoryTable(connection);
    const manifestHasFiles = manifest !== null && Object.keys(manifest.files).length > 0;
    const indexCurrent = manifest?.embedding_config_hash === embeddingConfig.configHash && (table !== null || !manifestHasFiles);
    const snapshot = await source({ manifest, indexCurrent });
    if (!snapshot) {
      await persistReadyStatus(target, startedAt, table ? "lancedb" : "none");
      return;
    }
    await applySnapshot({ target, connection, startedAt, snapshot, embeddingConfig }, table, manifest);
  } finally {
    if (!lent) {
      connection.close();
    }
  }
}

async function writeIndexingStartedStatus(target: MemoryIndexTarget, startedAt: string): Promise<string | null> {
  const previousStatus = await readPersistedStatus(target.paths);
  await writeMemorySyncStatus(target.paths, createMemorySyncStatus({
    state: "indexing",
    searchTarget: previousStatus?.search_target === "lancedb" ? "lancedb" : "none",
    detail: "Syncing workspace Memory in the background.",
    lastStartedAt: startedAt,
    lastSuccessfulAt: previousStatus?.last_successful_at ?? null
  }));
  return previousStatus?.last_successful_at ?? null;
}

// A failure is recorded in the status file rather than thrown: the index that was there stays
// searchable, and the next sync tries again.
export async function syncMemoryIndex(target: MemoryIndexTarget, source: MemoryIndexSource): Promise<void> {
  const startedAt = nowIso();
  await fsPromises.mkdir(target.paths.indexDir, { recursive: true });
  const lastSuccessfulAt = await writeIndexingStartedStatus(target, startedAt);

  try {
    await withWorkspaceMemoryWriteLock(target.workspaceRoot, () => syncWithinLock(target, source, startedAt));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeMemorySyncStatus(target.paths, createMemorySyncStatus({
      state: "error",
      searchTarget: (await readPersistedStatus(target.paths))?.search_target === "lancedb" ? "lancedb" : "none",
      detail: "Workspace Memory indexing failed.",
      error: message,
      lastStartedAt: startedAt,
      lastSuccessfulAt
    }));
    console.warn(`[memory] Failed to sync workspace Memory for ${target.workspaceRoot}: ${message}`);
  }
}
