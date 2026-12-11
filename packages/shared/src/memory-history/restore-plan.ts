import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { changedPaths, type ChangedPath } from "./diff.js";
import { runGit, type HistoryRepo } from "./git.js";
import {
  isRecordsPath,
  MEMORY_HISTORY_RECORDS_DIR,
  projectIdOfMemoryPath,
  projectRecordsPath,
  recordsScopeOfPath,
  scopePathspecs,
  workspaceRecordsPath
} from "./paths.js";
import { loadRecordsSnapshot } from "./records-snapshot.js";
import { headCommit, readBlob } from "./repo.js";
import { compareRecordFiles } from "./step-detail.js";
import type { MemoryRecordChange, MemoryRestoreFile } from "./types.js";

export interface RestorePlanInput {
  db: MemoryRecordsQuery;
  repo: HistoryRepo;
  workspaceId: string;
  target: string;
  projectId: string | null;
}

export interface RestoreChanges {
  files: MemoryRestoreFile[];
  records: MemoryRecordChange[];
  skipped: string[];
}

// What restoring to the target step would change. Save the current state first, so HEAD matches it.
export async function planRestore(input: RestorePlanInput): Promise<RestoreChanges> {
  const head = await headCommit(input.repo);
  if (!head) return { files: [], records: [], skipped: [] };
  const projectFilter = input.projectId ? null : await projectsAtTarget(input.repo, input.target);
  const changed = (await changedPaths(input.repo, head, input.target, scopePathspecs(input.projectId)))
    .filter((change) => !isRecordsPath(change.path) && includeProject(projectFilter, projectIdOfMemoryPath(change.path)));
  const uncaptured = await uncapturedPaths(input.repo);
  return {
    files: changed.filter((change) => !uncaptured.has(change.path)).map(toRestoreFile),
    skipped: changed.filter((change) => uncaptured.has(change.path)).map((change) => change.path),
    records: await planRecords(input, projectFilter)
  };
}

function toRestoreFile(change: ChangedPath): MemoryRestoreFile {
  const action = change.status === "added" ? "add_back" : change.status === "removed" ? "remove" : "revert";
  return { path: change.path, action };
}

function includeProject(projects: Set<string> | null, projectId: string | null): boolean {
  return !projects || !projectId || projects.has(projectId);
}

// A workspace restore leaves Projects that did not exist yet at the target as they are.
async function projectsAtTarget(repo: HistoryRepo, target: string): Promise<Set<string>> {
  const { stdout } = await runGit(repo, ["ls-tree", "-r", "--name-only", "-z", target]);
  const projects = new Set<string>();
  for (const file of stdout.split("\0")) {
    const projectId = projectIdOfMemoryPath(file) ?? recordsScopeOfPath(file)?.projectId;
    if (projectId) projects.add(projectId);
  }
  return projects;
}

// Files that differ from the saved state, such as ones too large to save: restoring would lose them.
async function uncapturedPaths(repo: HistoryRepo): Promise<Set<string>> {
  if (!repo.workTree) return new Set();
  const { stdout } = await runGit(repo, ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"], { workTree: true });
  return new Set(stdout.split("\0").filter((entry) => entry.length > 3 && !isRecordsPath(entry.slice(3))).map((entry) => entry.slice(3)));
}

async function planRecords(input: RestorePlanInput, projects: Set<string> | null): Promise<MemoryRecordChange[]> {
  const current = await loadRecordsSnapshot(input.db, input.workspaceId);
  const files = await recordFilesInScope(input, current);
  const existing = await existingProjects(input.db, input.workspaceId);
  const changes: MemoryRecordChange[] = [];
  for (const file of files) {
    const projectId = recordsScopeOfPath(file)?.projectId ?? null;
    if (projectId && (!existing.has(projectId) || !includeProject(projects, projectId))) continue;
    changes.push(...compareRecordFiles(file, current.get(file) ?? null, await readBlob(input.repo, input.target, file)));
  }
  return changes;
}

async function recordFilesInScope(input: RestorePlanInput, current: Map<string, string>): Promise<string[]> {
  if (input.projectId) return [projectRecordsPath(input.projectId)];
  const { stdout } = await runGit(input.repo, ["ls-tree", "-r", "--name-only", "-z", input.target, "--", MEMORY_HISTORY_RECORDS_DIR]);
  return [...new Set([workspaceRecordsPath(), ...current.keys(), ...stdout.split("\0").filter(Boolean)])];
}

// Records of deleted Projects can't come back.
async function existingProjects(db: MemoryRecordsQuery, workspaceId: string): Promise<Set<string>> {
  const result = await db("SELECT id FROM environments WHERE workspace_id = $1", [workspaceId]);
  return new Set(result.rows.map((row) => String(row.id)));
}
