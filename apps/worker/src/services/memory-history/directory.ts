import path from "node:path";
import { PROJECT_MEMORY_PARENT_DIRNAME, WORKSPACE_MEMORY_MAIN_FILENAME } from "@meowbert/shared";
import {
  hasHistoryRepo,
  listHistoryFiles,
  readHistoryBlobs,
  resolveMemoryHistoryTarget,
  type HistoryFile,
  type HistoryRepo
} from "@meowbert/shared/memory-history";
import type { MemoryDirectoryEntry, RunMemoryDirectory } from "@meowbert/run-executor/agent/ports/run-bootstrap";
import { memoryHistoryContext } from "./context.js";

const MAX_FILES_PER_SCOPE = 100;
const MAX_SUMMARY_BLOB_BYTES = 256 * 1024;
const MAX_SUMMARY_CHARS = 140;
const BINARY_SAMPLE_BYTES = 8 * 1024;
const PROJECT_ACTIONS_FILENAME = "actions.json";

const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".tiff", ".avif",
  ".pdf", ".zip", ".gz", ".tar", ".tgz", ".bz2", ".xz", ".7z", ".rar",
  ".mp3", ".mp4", ".wav", ".ogg", ".mov", ".webm", ".avi",
  ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".woff", ".woff2", ".ttf", ".otf", ".eot", ".db", ".sqlite", ".sqlite3", ".wasm"
]);

interface ScopedHistoryFile {
  relativePath: string;
  file: HistoryFile;
}

function comparePath(left: ScopedHistoryFile, right: ScopedHistoryFile): number {
  return left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0;
}

function hasHiddenSegment(relativePath: string): boolean {
  return relativePath.split("/").some((segment) => segment.startsWith("."));
}

function isReadableTextCandidate(file: HistoryFile): boolean {
  if (file.sizeBytes <= 0 || file.sizeBytes > MAX_SUMMARY_BLOB_BYTES) return false;
  return !BINARY_EXTENSIONS.has(path.posix.extname(file.path).toLowerCase());
}

function isBinarySample(buffer: Buffer): boolean {
  const limit = Math.min(buffer.length, BINARY_SAMPLE_BYTES);
  for (let index = 0; index < limit; index += 1) {
    if (buffer[index] === 0) return true;
  }
  return false;
}

function normalizeSummaryText(raw: string): string | null {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (collapsed.length === 0) return null;
  if (collapsed.length <= MAX_SUMMARY_CHARS) return collapsed;
  return `${collapsed.slice(0, MAX_SUMMARY_CHARS - 1).trimEnd()}…`;
}

function parseFrontmatter(content: string): { description: string | null; body: string } {
  const match = content.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return { description: null, body: content };
  const frontmatter = match[1] ?? "";
  const descMatch = frontmatter.match(/^(?:description|summary)\s*:\s*(.+)$/im);
  const rawDesc = descMatch?.[1]?.trim().replace(/^["']|["']$/g, "") ?? "";
  return {
    description: rawDesc.length > 0 && rawDesc !== "|" && rawDesc !== ">" ? normalizeSummaryText(rawDesc) : null,
    body: content.slice(match[0].length)
  };
}

function normalizeIdentifier(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function isPlainProseLine(line: string): boolean {
  return !/^(?:#|[-*+]\s|\d+\.\s|>|```|~~~|\||<|\{|\[)/.test(line);
}

function isSkippedLine(line: string): boolean {
  return line.length === 0 || /^<!--[\s\S]*-->$/.test(line) || /^(?:-{3,}|\*{3,}|_{3,})$/.test(line);
}

// Extracts a concise single-line summary from a Memory text file: frontmatter description first,
// otherwise the opening heading / description line. Pure and deterministic.
export function extractMemoryFileSummary(relativePath: string, rawContent: string): string | null {
  const content = rawContent.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const { description, body } = parseFrontmatter(content);
  if (description) return description;

  const lines = body.split("\n").map((line) => line.trim()).filter((line) => !isSkippedLine(line));
  const first = lines[0];
  if (!first || /^(?:```|~~~|\{|\[)/.test(first)) return null;

  const headingMatch = first.match(/^#{1,6}\s+(.+?)\s*#*$/);
  if (headingMatch) {
    const heading = headingMatch[1]!.trim();
    const next = lines[1];
    if (next && isPlainProseLine(next)) {
      const stem = path.posix.basename(relativePath, path.posix.extname(relativePath));
      if (normalizeIdentifier(heading) === normalizeIdentifier(stem)) {
        return normalizeSummaryText(next);
      }
      return normalizeSummaryText(`${heading} — ${next}`);
    }
    return normalizeSummaryText(heading);
  }

  return normalizeSummaryText(first.replace(/^(?:>\s*|[-*+]\s+)/, ""));
}

function partitionHistoryFiles(files: readonly HistoryFile[], projectId: string): {
  workspace: ScopedHistoryFile[];
  project: ScopedHistoryFile[];
} {
  const projectsRootPrefix = `${PROJECT_MEMORY_PARENT_DIRNAME}/`;
  const currentProjectPrefix = `${projectsRootPrefix}${projectId}/`;
  const workspace: ScopedHistoryFile[] = [];
  const project: ScopedHistoryFile[] = [];

  for (const file of files) {
    if (file.path.startsWith(currentProjectPrefix)) {
      const relativePath = file.path.slice(currentProjectPrefix.length);
      if (!relativePath || relativePath === WORKSPACE_MEMORY_MAIN_FILENAME || relativePath === PROJECT_ACTIONS_FILENAME || hasHiddenSegment(relativePath)) continue;
      project.push({ relativePath, file });
      continue;
    }
    if (file.path.startsWith(projectsRootPrefix)) continue;
    if (file.path === WORKSPACE_MEMORY_MAIN_FILENAME || hasHiddenSegment(file.path)) continue;
    workspace.push({ relativePath: file.path, file });
  }

  workspace.sort(comparePath);
  project.sort(comparePath);
  return { workspace, project };
}

function toEntries(items: readonly ScopedHistoryFile[], blobs: ReadonlyMap<string, Buffer>): MemoryDirectoryEntry[] {
  return items.map(({ relativePath, file }) => {
    const buffer = blobs.get(file.blob);
    const summary = buffer && !isBinarySample(buffer)
      ? extractMemoryFileSummary(relativePath, buffer.toString("utf8"))
      : null;
    return { path: relativePath, summary };
  });
}

// Reads the workspace + current-project topic file directory directly from the local Memory
// history repository (no remote storage walk).
export async function readMemoryDirectoryFromRepo(repo: HistoryRepo, projectId: string): Promise<RunMemoryDirectory | null> {
  const { files } = await listHistoryFiles(repo);
  const partitioned = partitionHistoryFiles(files, projectId);
  const workspaceFiles = partitioned.workspace.slice(0, MAX_FILES_PER_SCOPE);
  const projectFiles = partitioned.project.slice(0, MAX_FILES_PER_SCOPE);
  const omittedWorkspace = partitioned.workspace.length - workspaceFiles.length;
  const omittedProject = partitioned.project.length - projectFiles.length;

  if (workspaceFiles.length === 0 && projectFiles.length === 0) return null;

  const blobIds = [...new Set(
    [...projectFiles, ...workspaceFiles]
      .filter(({ file }) => isReadableTextCandidate(file))
      .map(({ file }) => file.blob)
  )];
  const blobs = blobIds.length > 0 ? await readHistoryBlobs(repo, blobIds) : new Map<string, Buffer>();

  return {
    workspace: toEntries(workspaceFiles, blobs),
    project: toEntries(projectFiles, blobs),
    ...(omittedWorkspace > 0 ? { omittedWorkspace } : {}),
    ...(omittedProject > 0 ? { omittedProject } : {})
  };
}

export async function loadRunMemoryDirectory(input: {
  workspaceId: string;
  projectId: string;
  memoryEnabled: boolean;
}): Promise<RunMemoryDirectory | null> {
  if (!input.memoryEnabled) return null;
  try {
    const { target } = await resolveMemoryHistoryTarget(memoryHistoryContext(), input.workspaceId);
    // Device workspaces keep records-only history (workTree is null) and have no server-side files.
    if (!target || !target.repo.workTree) return null;
    if (!(await hasHistoryRepo(target.repo))) return null;
    return await readMemoryDirectoryFromRepo(target.repo, input.projectId);
  } catch (error) {
    console.warn(`[memory-directory] Unable to read Memory topic directory for workspace ${input.workspaceId}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}
