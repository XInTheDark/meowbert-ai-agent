import { changedPaths, readFileChange } from "./diff.js";
import type { HistoryRepo } from "./git.js";
import { readSteps } from "./log.js";
import { isRecordsPath, recordsScopeOfPath, scopePathspecs } from "./paths.js";
import { parseRecordsFile, sameRecord } from "./records-snapshot.js";
import { baseOf, isHistoryStep, readBlob } from "./repo.js";
import type { MemoryHistoryStepDetail, MemoryRecordChange } from "./types.js";

const MAX_FILES = 100;

// What one step changed, within a Project or across the workspace.
export async function readHistoryStep(repo: HistoryRepo, id: string, projectId: string | null): Promise<MemoryHistoryStepDetail | null> {
  if (!(await isHistoryStep(repo, id))) return null;
  const [step] = await readSteps(repo, ["--no-walk", id]);
  if (!step) return null;
  const base = baseOf(step.parentId);
  const changed = await changedPaths(repo, base, id, scopePathspecs(projectId));
  const fileChanges = changed.filter((change) => !isRecordsPath(change.path)).slice(0, MAX_FILES);
  const files = [];
  for (const change of fileChanges) files.push(await readFileChange(repo, base, id, change));
  const records: MemoryRecordChange[] = [];
  for (const change of changed.filter((entry) => isRecordsPath(entry.path))) {
    records.push(...await compareRecordFiles(change.path, await readBlob(repo, base, change.path), await readBlob(repo, id, change.path)));
  }
  return { step: { ...step, files: files.length, records: records.length }, files, records };
}

export function compareRecordFiles(file: string, before: string | null, after: string | null): MemoryRecordChange[] {
  const scope = recordsScopeOfPath(file);
  if (!scope) return [];
  const old = parseRecordsFile(before);
  const next = parseRecordsFile(after);
  const keys = [...new Set([...old.keys(), ...next.keys()])].sort();
  return keys.flatMap((key) => {
    const from = old.get(key) ?? null;
    const to = next.get(key) ?? null;
    if (from && to && sameRecord(from, to)) return [];
    return [{ ...scope, key, before: from, after: to }];
  });
}
