import type { MemoryDirectoryEntry, RunMemoryDirectory } from "./ports/run-bootstrap.js";

// Deterministic directory of .memory topic files (workspace + current project) so the model sees
// what exists without relying on manually maintained links in MEMORY.md. Project files take
// priority over workspace files when the listing exceeds the prompt budget.
export const MEMORY_DIRECTORY_PROMPT_MAX_CHARS = 8_000;

function formatDirectoryLine(entry: MemoryDirectoryEntry): string {
  const summary = entry.summary?.replace(/\s*\n\s*/g, " ").trim() ?? "";
  return summary.length > 0 ? `- \`${entry.path}\` — ${summary}` : `- \`${entry.path}\``;
}

function renderScopeEntries(entries: readonly MemoryDirectoryEntry[], initialOmitted: number, remainingChars: number): {
  lines: string[];
  omitted: number;
  usedChars: number;
} {
  const lines: string[] = [];
  let usedChars = 0;
  for (const entry of entries) {
    const line = formatDirectoryLine(entry);
    if (usedChars + line.length + 1 > remainingChars) break;
    lines.push(line);
    usedChars += line.length + 1;
  }
  return {
    lines,
    omitted: initialOmitted + (entries.length - lines.length),
    usedChars
  };
}

function formatScopeBlock(heading: string, result: { lines: string[]; omitted: number }): string[] {
  if (result.lines.length === 0 && result.omitted === 0) return [];
  return [
    heading,
    ...result.lines,
    ...(result.omitted > 0
      ? [`- …and ${result.omitted.toLocaleString("en-US")} more ${result.omitted === 1 ? "file" : "files"} not listed.`]
      : []),
    ""
  ];
}

export function renderMemoryDirectory(directory: RunMemoryDirectory, maxChars = MEMORY_DIRECTORY_PROMPT_MAX_CHARS): {
  project: { lines: string[]; omitted: number };
  workspace: { lines: string[]; omitted: number };
} {
  const project = renderScopeEntries(directory.project, directory.omittedProject ?? 0, maxChars);
  const workspace = renderScopeEntries(directory.workspace, directory.omittedWorkspace ?? 0, Math.max(0, maxChars - project.usedChars));
  return {
    project: { lines: project.lines, omitted: project.omitted },
    workspace: { lines: workspace.lines, omitted: workspace.omitted }
  };
}

export function buildMemoryDirectorySection(directory: RunMemoryDirectory | null): string[] {
  if (!directory) return [];
  const rendered = renderMemoryDirectory(directory);
  const projectBlock = formatScopeBlock("**Project (`$PROJECT_MEMORY_DIR`):**", rendered.project);
  const workspaceBlock = formatScopeBlock("**Workspace (`$MEMORY_DIR`):**", rendered.workspace);
  if (projectBlock.length === 0 && workspaceBlock.length === 0) return [];
  return [
    "### Memory Topic Files",
    "Other files currently in Memory, with each file's opening summary (open or search when relevant):",
    "",
    ...projectBlock,
    ...workspaceBlock
  ];
}
