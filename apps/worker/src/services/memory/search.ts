import path from "node:path";
import { isWithinPath, PROJECT_MEMORY_PARENT_DIRNAME, WORKSPACE_MEMORY_DIRNAME } from "@meowbert/shared";
import { resolveMemoryEmbeddingConfig } from "./embedding-config.js";
import { readScore, runHybridQuery } from "./hybrid-query.js";
import { applyEmbeddingTemplate, embedTexts } from "./indexing.js";
import {
  getWorkspaceMemoryPaths,
  readMemoryManifest,
  type MemorySearchResult,
  type MemorySearchScope
} from "./shared.js";
import { assertVectorDimensionsMatch, openMemoryConnection, openMemoryTable, readMemorySyncStatus } from "./storage.js";
import { refreshWorkspaceMemoryIndex } from "./refresh.js";
import { awaitMemorySyncWithin } from "./watcher.js";

function escapeSqlString(value: string): string {
  return value.replace(/'/g, "''");
}

function escapeSqlLike(value: string): string {
  return escapeSqlString(value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_"));
}

function buildRelativePathPrefixPredicate(relativePathPrefix: string): string {
  return `relative_path LIKE '${escapeSqlLike(relativePathPrefix)}%' ESCAPE '\\'`;
}

function buildRelativePathTargetPredicate(relativePath: string): string {
  const normalized = relativePath.endsWith("/") ? relativePath : `${relativePath}/`;
  return `(relative_path = '${escapeSqlString(relativePath.replace(/\/$/, ""))}' OR ${buildRelativePathPrefixPredicate(normalized)})`;
}

function normalizeMemorySearchPath(rawPath: string, memoryDir: string): string | null {
  const trimmed = rawPath.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const resolvedMemoryDir = path.resolve(memoryDir);
  const relativeCandidate = path.isAbsolute(trimmed)
    ? path.relative(resolvedMemoryDir, path.resolve(trimmed))
    : trimmed;
  if (!isWithinPath(resolvedMemoryDir, path.resolve(resolvedMemoryDir, trimmed))) {
    return null;
  }

  const normalized = relativeCandidate.replace(/\\/g, "/").replace(/^\/+/, "");
  const parts = normalized.split("/").filter((part) => part.length > 0);
  if (parts.some((part) => part === "." || part === "..")) {
    return null;
  }

  const memoryRelativePath = normalized === WORKSPACE_MEMORY_DIRNAME || normalized.startsWith(`${WORKSPACE_MEMORY_DIRNAME}/`)
    ? normalized
    : `${WORKSPACE_MEMORY_DIRNAME}/${normalized}`;
  return memoryRelativePath.endsWith("/") ? memoryRelativePath : memoryRelativePath.replace(/\/+$/, "");
}

function buildScopePredicate(scope: MemorySearchScope, currentProjectId?: string | null): string | null {
  if (scope === "current_project") {
    if (!currentProjectId || currentProjectId.trim().length === 0) {
      return "1 = 0";
    }
    return buildRelativePathPrefixPredicate(`${WORKSPACE_MEMORY_DIRNAME}/${PROJECT_MEMORY_PARENT_DIRNAME}/${currentProjectId}/`);
  }

  if (scope === "workspace") {
    return `relative_path NOT LIKE '${escapeSqlLike(`${WORKSPACE_MEMORY_DIRNAME}/${PROJECT_MEMORY_PARENT_DIRNAME}/`)}%' ESCAPE '\\'`;
  }

  return null;
}

function buildPathsPredicate(paths: string[] | null | undefined, memoryDir: string): string | null {
  if (!paths || paths.length === 0) {
    return null;
  }

  const predicates = paths
    .map((rawPath) => normalizeMemorySearchPath(rawPath, memoryDir))
    .filter((value): value is string => value !== null)
    .map(buildRelativePathTargetPredicate);

  if (predicates.length === 0) {
    return "1 = 0";
  }

  return `(${predicates.join(" OR ")})`;
}

function buildMemorySearchPredicate(input: {
  scope: MemorySearchScope;
  memoryDir: string;
  paths?: string[] | null;
  currentProjectId?: string | null;
}): string | null {
  const predicates = [
    buildScopePredicate(input.scope, input.currentProjectId),
    buildPathsPredicate(input.paths, input.memoryDir)
  ].filter((value): value is string => value !== null);

  if (predicates.length === 0) {
    return null;
  }

  return predicates.map((predicate) => `(${predicate})`).join(" AND ");
}

const RESULT_COLUMNS = ["id", "text", "file_path", "relative_path", "line_start", "line_end"];
export async function searchMemoryIndex(input: {
  workspaceId: string;
  workspaceRoot: string;
  currentProjectId?: string | null;
  query: string;
  limit: number;
  scope?: MemorySearchScope | null;
  paths?: string[] | null;
  // How long to wait for an index that has to be built first. Defaults to MEMORY_SYNC_WAIT_MS.
  syncWaitMs?: number;
}): Promise<MemorySearchResult> {
  const paths = getWorkspaceMemoryPaths(input.workspaceRoot);
  const embeddingConfig = await resolveMemoryEmbeddingConfig();
  let manifest = await readMemoryManifest(paths);
  if (manifest?.embedding_config_hash !== embeddingConfig.configHash) {
    // The index is missing or was built with other embedding settings. Building it re-embeds all of
    // Memory, so a search waits only briefly and otherwise answers with the sync status and no items.
    await awaitMemorySyncWithin(input.workspaceRoot, async () => {
      await refreshWorkspaceMemoryIndex({ workspaceId: input.workspaceId, workspaceRoot: input.workspaceRoot });
    }, input.syncWaitMs);
    manifest = await readMemoryManifest(paths);
  }
  const syncStatus = await readMemorySyncStatus(input.workspaceRoot);
  if (manifest?.embedding_config_hash !== embeddingConfig.configHash) {
    return { sync_status: syncStatus, items: [] };
  }
  const connection = await openMemoryConnection(paths);
  try {
    const table = await openMemoryTable(connection);
    if (!table) {
      return {
        sync_status: syncStatus,
        items: []
      };
    }

    const queryText = applyEmbeddingTemplate(embeddingConfig.queryPromptTemplate, input.query);
    const [queryVector] = await embedTexts([queryText], embeddingConfig);
    await assertVectorDimensionsMatch(table, queryVector.length);
    const predicate = buildMemorySearchPredicate({
      scope: input.scope ?? "all",
      memoryDir: paths.memoryDir,
      paths: input.paths,
      currentProjectId: input.currentProjectId
    });
    const rows = await runHybridQuery({ table, queryVector, queryText: input.query, predicate, limit: input.limit, columns: RESULT_COLUMNS });

    return {
      sync_status: syncStatus,
      items: rows.map((row) => ({
        id: typeof row.id === "string" ? row.id : "",
        score: readScore(row),
        text: typeof row.text === "string" ? row.text : "",
        file_path: typeof row.file_path === "string" ? row.file_path : "",
        relative_path: typeof row.relative_path === "string" ? row.relative_path : "",
        line_start: typeof row.line_start === "number" ? row.line_start : null,
        line_end: typeof row.line_end === "number" ? row.line_end : null
      }))
    };
  } finally {
    connection.close();
  }
}
