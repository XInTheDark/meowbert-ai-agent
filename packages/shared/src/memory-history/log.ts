import { runGit, type HistoryRepo } from "./git.js";
import { parseStepMessage } from "./message.js";
import { isRecordsPath, MEMORY_HISTORY_RECORDS_DIR, projectRecordsPath, scopePathspecs } from "./paths.js";
import { parseRecordLine } from "./records-snapshot.js";
import { headCommit } from "./repo.js";
import type { MemoryHistoryStep } from "./types.js";

const STEP_FORMAT = "--format=%x1e%H%x1f%P%x1f%aI%x1f%B%x1f";

export interface ListStepsInput {
  projectId: string | null;
  // Steps older than this one.
  before?: string | null;
  limit: number;
}

export async function listHistorySteps(repo: HistoryRepo, input: ListStepsInput): Promise<MemoryHistoryStep[]> {
  if (!(await headCommit(repo))) return [];
  const from = input.before ? ["--skip=1", input.before] : ["refs/heads/main"];
  const steps = await readSteps(repo, [`--max-count=${input.limit}`, ...from, "--", ...scopePathspecs(input.projectId)]);
  const counts = await countRecordChanges(repo, steps.map((step) => step.id), input.projectId);
  return steps.map((step) => ({ ...step, records: counts.get(step.id) ?? 0 }));
}

// Steps in the revision range, with the number of Memory files each changed.
export async function readSteps(repo: HistoryRepo, revisionArgs: string[]): Promise<MemoryHistoryStep[]> {
  const { stdout } = await runGit(repo, ["log", STEP_FORMAT, "--name-status", "--no-renames", ...revisionArgs]);
  return stdout.split("\x1e").filter(Boolean).map((chunk) => {
    const [id = "", parents = "", at = "", message = "", changes = ""] = chunk.split("\x1f");
    const meta = parseStepMessage(message);
    const files = changes.split("\n").filter((line) => line.includes("\t") && !isRecordsPath(line.split("\t")[1]!)).length;
    return { id, parentId: parents.split(" ")[0] || null, at, ...meta, files, records: 0 };
  });
}

// Each records line is one record, so the keys on changed lines are the records changed.
export async function countRecordChanges(repo: HistoryRepo, ids: string[], projectId: string | null): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) return counts;
  const pathspec = projectId ? projectRecordsPath(projectId) : MEMORY_HISTORY_RECORDS_DIR;
  const { stdout } = await runGit(repo, ["log", "--no-walk=unsorted", "--format=%x1e%H%x1f", "-p", "-U0", "--no-renames", ...ids, "--", pathspec]);
  for (const chunk of stdout.split("\x1e").filter(Boolean)) {
    const [id = "", patch = ""] = chunk.split("\x1f");
    counts.set(id, changedRecordKeys(patch).size);
  }
  return counts;
}

function changedRecordKeys(patch: string): Set<string> {
  const keys = new Set<string>();
  let file = "";
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) file = line;
    else if (line.startsWith("+{") || line.startsWith("-{")) {
      const record = parseRecordLine(line.slice(1));
      if (record) keys.add(`${file}\0${record.key}`);
    }
  }
  return keys;
}

// The latest step that touched each file under a folder of .memory, for "last changed by".
export async function lastChangesByPath(repo: HistoryRepo, folder: string, limit = 500): Promise<Map<string, MemoryHistoryStep>> {
  if (!(await headCommit(repo))) return new Map();
  const { stdout } = await runGit(repo, ["log", STEP_FORMAT, "--name-status", "--no-renames", `--max-count=${limit}`, "refs/heads/main", "--", folder]);
  const latest = new Map<string, MemoryHistoryStep>();
  for (const chunk of stdout.split("\x1e").filter(Boolean)) {
    const [id = "", parents = "", at = "", message = "", changes = ""] = chunk.split("\x1f");
    const step = { id, parentId: parents.split(" ")[0] || null, at, ...parseStepMessage(message), files: 0, records: 0 };
    for (const line of changes.split("\n")) {
      const file = line.split("\t")[1];
      if (file && !latest.has(file)) latest.set(file, step);
    }
  }
  return latest;
}
