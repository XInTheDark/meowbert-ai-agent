import path from "node:path";
import {
  PROJECT_MEMORY_PARENT_DIRNAME,
  WORKSPACE_MEMORY_DIRNAME,
  WORKSPACE_MEMORY_MAIN_FILENAME,
  WORKSPACE_MEMORY_THINKING_FILENAME
} from "@meowbert/shared";
import { CONTINUITY_NOTE_PATH, LOG_NOTE_PATH } from "../context-management-v2/note-paths.js";
import { buildMemoryDirectorySection } from "./memory-directory-prompt.js";
import { buildPinnedRecordsSection } from "./memory-records-prompt.js";
import type { RunMemoryDirectory, RunMemoryRecords } from "./ports/run-bootstrap.js";

// The Memory section of the system prompt: one map of everything that carries over between runs and
// context windows, what each part is for, and the files every run loads.
export interface MemoryPromptOptions {
  workspaceRoot: string;
  thoughtPersistenceEnabled: boolean;
  // Context windows with private notes (continuity.md, log.md); they replace the .thinking log.
  taskNotesEnabled: boolean;
  allowMemorySearch: boolean;
  memoryMainFilePath: string | null;
  memoryMainFileContent: string | null;
  memoryMainFileTruncated: boolean;
  projectMemoryMainFilePath: string | null;
  projectMemoryMainFileContent: string | null;
  projectMemoryMainFileTruncated: boolean;
  memoryRecords: RunMemoryRecords | null;
  memoryDirectory?: RunMemoryDirectory | null;
  // Read-only tasks and the Project Master can query records but not change them.
  memoryRecordsWritable: boolean;
  fileIndexSection: string;
}

interface MemoryPaths {
  memoryDir: string;
  memoryMainFilePath: string;
  projectMemoryDir: string | null;
  thinkingFilePath: string;
  showThinking: boolean;
}

function resolveMemoryPaths(options: MemoryPromptOptions): MemoryPaths {
  const memoryDir = path.resolve(options.workspaceRoot, WORKSPACE_MEMORY_DIRNAME);
  const projectMemoryDir = options.projectMemoryMainFilePath ? path.dirname(options.projectMemoryMainFilePath) : null;
  return {
    memoryDir,
    memoryMainFilePath: options.memoryMainFilePath ?? path.resolve(memoryDir, WORKSPACE_MEMORY_MAIN_FILENAME),
    projectMemoryDir,
    thinkingFilePath: path.resolve(projectMemoryDir ?? memoryDir, WORKSPACE_MEMORY_THINKING_FILENAME),
    showThinking: options.thoughtPersistenceEnabled && !options.taskNotesEnabled
  };
}

function buildMemoryTree(options: MemoryPromptOptions, paths: MemoryPaths): string {
  const projectDir = paths.projectMemoryDir ?? path.resolve(paths.memoryDir, PROJECT_MEMORY_PARENT_DIRNAME, "<project id>");
  const rows: Array<[string, string]> = [
    [`${paths.memoryDir}/`, "workspace memory ($MEMORY_DIR), shared by every project"],
    ["├── MEMORY.md", "loaded into every run: workspace overview that links to topic files"],
    ["├── <topic>.md", "workspace detail, one subject per file: open or search when needed"],
    [`└── ${PROJECT_MEMORY_PARENT_DIRNAME}/${path.basename(projectDir)}/`, "this project only ($PROJECT_MEMORY_DIR)"],
    ["    ├── MEMORY.md", "loaded into every run: project overview that links to topic files"],
    [`    ${paths.showThinking ? "├──" : "└──"} <topic>.md`, "project detail: open or search when needed"],
    ...(paths.showThinking ? [["    └── .thinking", "your checkpoint log for work in progress"] as [string, string]] : []),
    ["Memory records (memory_* tools)", "settled points kept in the database, per workspace, project, task or Agent Swarm"],
    ["├── pinned", "listed below in every run"],
    ["└── unpinned", "found with memory_query when needed"],
    ...(options.taskNotesEnabled
      ? [
          ["Task notes (notes_* tools)", "this task only, kept in the database rather than as files"],
          [`├── ${CONTINUITY_NOTE_PATH}`, "current state of this task: opens every new context window"],
          [`└── ${LOG_NOTE_PATH}`, "running record of this task: read or search when needed"]
        ] as Array<[string, string]>
      : [])
  ];
  const width = Math.max(...rows.map(([name]) => name.length)) + 2;
  return ["```text", ...rows.map(([name, purpose]) => `${name.padEnd(width)}${purpose}`), "```"].join("\n");
}

function buildPlacementGuidance(options: MemoryPromptOptions, paths: MemoryPaths): string[] {
  const shortLived = options.taskNotesEnabled ? "the task notes" : paths.showThinking ? "`.thinking`" : "your working files";
  return [
    `- **Workspace \`MEMORY.md\`** (\`${paths.memoryMainFilePath}\`): global workspace knowledge, user preferences, cross-project conventions, and facts that apply across projects.`,
    options.projectMemoryMainFilePath
      ? `- **Project \`MEMORY.md\`** (\`${options.projectMemoryMainFilePath}\`): an overview of this project, how its work is organized, local commands, and links to its topic files.`
      : `- Project memory normally lives under \`${path.resolve(paths.memoryDir, PROJECT_MEMORY_PARENT_DIRNAME)}\`; use it for project-specific knowledge.`,
    buildRecordsGuidance(options),
    "- Both `MEMORY.md` files are loaded into every run, so keep them short: an overview of what matters most that links to the topic files holding the detail.",
    "- Put the detail in topic files, one subject per file (and a shallow folder or two when a subject grows), named so their content is obvious and starting with a one-line description. Be thorough there: decisions with their reasons, exact commands, how things work, and specifics a later run would otherwise have to rediscover.",
    `- Where something belongs: the progress of this task goes in ${shortLived}; what a later task in this project needs goes in project memory; what every project needs goes in workspace memory.`,
    `- Keep noise out of Memory. Progress logs, temporary investigation notes, unchecked guesses and conversation recaps usually belong in ${shortLived}. Some recaps are worth keeping, such as a running summary of what you've taught the user so far, so use your judgment.`,
    "- When something changes, update the file that covers it instead of adding one that contradicts it, and remove notes that are stale or duplicated. Preserve anything still plausibly useful."
  ];
}

function buildRecordsGuidance(options: MemoryPromptOptions): string {
  const base = "- **Memory records**: short settled points that later runs must not miss or contradict, such as what the user decided or asked for, constraints and targets, deadlines, accounts and resources, methods in use, and approaches ruled out. Each has a key, a scope (`task`, `project` or `workspace`, plus `swarm` in an Agent Swarm) and its source.";
  if (!options.memoryRecordsWritable) return `${base} This run can read them with \`memory_query\` but not change them.`;
  return `${base} Save a point with \`memory_set\` as soon as it is settled. When it changes, set the same key again instead of adding another, and use \`memory_retire\` when it no longer holds. Pin what every run must see; leave background facts unpinned for \`memory_query\`.`;
}

function buildSharingGuidance(options: MemoryPromptOptions): string[] {
  return [
    "- Other tasks share Memory. For shell edits, use a foreground `run_shell` with `memory_write: true`, reading the latest files and merging your changes inside that same command. This shares a workspace lock with `index_save`. Keep edits short, never launch background writers inside it, and don't call `index_save` while holding the shell lock. Prefer separate topic files for independent contributions. Direct edits without the flag remain possible but do not coordinate with other writers.",
    "- Keep important claims traceable: cite source paths or task/message IDs and when you last checked them. Distinguish user instructions, verified observations and unresolved hypotheses; an earlier agent saying a change worked is not verification. Use `read_task_evidence` to inspect the original messages and tool results when needed.",
    "- Prefix every new Memory entry with the current date and time.",
    "- If you pick up something important or notice that a `MEMORY.md` file or a record has gone stale, take a moment to update it before wrapping up the task.",
    options.allowMemorySearch
      ? "- Use `memory_search` to quickly find relevant entries before opening or editing files by hand. Use `scope: \"current_project\"` when the answer should come from project memory, `scope: \"workspace\"` for global memory, and `scope: \"all\"` when either layer could matter."
      : "- The `memory_search` tool isn't available this run, but you can still browse and edit `.memory` directly through the filesystem."
  ];
}

function buildThinkingSection(paths: MemoryPaths): string[] {
  if (!paths.showThinking) return [];
  return [
    "### Thought Persistence Checkpoints",
    `- **Checkpoint file** (\`.thinking\`): \`${paths.thinkingFilePath}\``,
    "- Treat `.thinking` as your persistent checkpoint log for non-trivial work. Create it if it doesn't exist, then keep it updated as you go.",
    "- Use it regularly: at the beginning of a task once you have a plan, after meaningful checkpoints, and after reading important files that future turns may need summarized.",
    "- Good things to persist there include your current implementation plan, notable findings, summaries of important files, progress made, blockers, and your next likely actions.",
    "- Whenever the conversation has been compacted, or whenever you resume after losing context, read `.thinking` to pick up where you left off before taking more actions.",
    ""
  ];
}

function buildLoadedFile(input: { heading: string; label: string; content: string | null; empty: string; truncated: string | null }): string[] {
  const content = input.content?.trim() ?? "";
  return [
    `### ${input.heading}`,
    content.length > 0
      ? [`The following is the current content of the ${input.label} (auto-included for context):`, "", "```md", content, "```"].join("\n")
      : input.empty,
    ...(input.truncated ? ["", input.truncated] : []),
    ""
  ];
}

function buildLoadedFiles(options: MemoryPromptOptions): string[] {
  return [
    ...buildLoadedFile({
      heading: "Current Workspace MEMORY.md Contents",
      label: "workspace `MEMORY.md`",
      content: options.memoryMainFileContent,
      empty: "The workspace `MEMORY.md` is currently empty — feel free to start populating it with workspace-level knowledge as you learn things worth remembering.",
      truncated: options.memoryMainFileTruncated ? "**Note:** workspace `MEMORY.md` was too long to include in full and has been truncated. Try to keep it concise and focused on what matters most." : null
    }),
    ...buildLoadedFile({
      heading: "Current Project MEMORY.md Contents",
      label: "project `MEMORY.md`",
      content: options.projectMemoryMainFileContent,
      empty: "The project `MEMORY.md` is currently empty — use it for an overview of this project and links to its topic files.",
      truncated: options.projectMemoryMainFileTruncated ? "**Note:** project `MEMORY.md` was too long to include in full and has been truncated. Try to keep it concise and focused on what matters most." : null
    }),
    ...buildMemoryDirectorySection(options.memoryDirectory ?? null),
    ...buildPinnedRecordsSection(options.memoryRecords)
  ];
}

export function buildMemorySection(options: MemoryPromptOptions): string[] {
  const paths = resolveMemoryPaths(options);
  return [
    "## Memory",
    "",
    "This workspace has Memory enabled: files that later runs read, shared by every task in this workspace, with a folder for this project. Memory is a real filesystem with good search, so its files can be as detailed as they need to be. What matters is signal: everything in it should still be true and useful to a later run working on something else.",
    "",
    "Everything that carries over between runs and context windows:",
    "",
    buildMemoryTree(options, paths),
    "",
    ...buildPlacementGuidance(options, paths),
    ...buildSharingGuidance(options),
    "",
    options.fileIndexSection,
    "",
    ...buildThinkingSection(paths),
    ...buildLoadedFiles(options)
  ];
}
