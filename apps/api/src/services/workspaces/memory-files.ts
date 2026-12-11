import { lastChangesByPath, resolveMemoryHistoryTarget, type MemoryFileContent, type MemoryFileEntry } from "@meowbert/shared/memory-history";
import { listMemoryFiles, readMemoryFile, writeMemoryFile, MemoryFileError } from "@meowbert/shared/memory-files";
import { query } from "../../lib/db.js";
import { memoryHistoryContext } from "../memory-history/context.js";
import { withUserNames } from "../memory-history/read.js";
import { saveMemoryHistoryQuietly } from "../memory-history/save.js";
import { ensureWorkspaceStorageRoot } from "./workspace-storage.js";
import { ensureProjectMemoryFiles, ensureWorkspaceMemoryFiles, isWorkspaceMemoryEnabled } from "./workspace-memory.js";

// The Memory page's files. Device workspaces keep theirs on the device, so this refuses them.
async function openMemory(workspaceId: string, projectId: string | null): Promise<string> {
  if (!(await isWorkspaceMemoryEnabled(workspaceId))) throw new MemoryFileError("Memory is disabled for this workspace.");
  const workspace = await query<{ id: string; root_path: string; storage_backend_id: string }>(
    "SELECT id, root_path, storage_backend_id FROM workspaces WHERE id = $1", [workspaceId]
  );
  if (!workspace.rows[0]) throw new MemoryFileError("Workspace not found.", 404);
  const root = await ensureWorkspaceStorageRoot(workspace.rows[0]);
  await ensureWorkspaceMemoryFiles(root);
  if (projectId) {
    const project = await query<{ name: string }>("SELECT name FROM environments WHERE id = $1 AND workspace_id = $2", [projectId, workspaceId]);
    if (!project.rows[0]) throw new MemoryFileError("Project not found in this workspace.", 404);
    await ensureProjectMemoryFiles({ workspaceRoot: root, projectId, projectName: project.rows[0].name });
  }
  return root;
}

export async function listWorkspaceMemoryFiles(workspaceId: string, projectId: string | null): Promise<MemoryFileEntry[]> {
  const root = await openMemory(workspaceId, projectId);
  const files = await listMemoryFiles(root, projectId);
  return addLastChanges(workspaceId, projectId, files);
}

// "Changed by" comes from history, so it is only there when history is.
async function addLastChanges(workspaceId: string, projectId: string | null, files: MemoryFileEntry[]): Promise<MemoryFileEntry[]> {
  const { target } = await resolveMemoryHistoryTarget(memoryHistoryContext(), workspaceId);
  if (!target) return files;
  const prefix = projectId ? `projects/${projectId}/` : "";
  const changes = await lastChangesByPath(target.repo, projectId ? `projects/${projectId}` : ".").catch(() => new Map());
  const named = await withUserNames([...changes.values()]);
  const byId = new Map(named.map((step) => [step.id, step]));
  return files.map((file) => {
    const step = changes.get(`${prefix}${file.path}`);
    if (!step) return file;
    const { at, source, title, taskId, projectId: stepProject, userId, userName } = byId.get(step.id)!;
    return { ...file, lastChange: { at, source, title, taskId, projectId: stepProject, userId, userName } };
  });
}

export async function readWorkspaceMemoryFile(workspaceId: string, projectId: string | null, filePath: string): Promise<MemoryFileContent> {
  const workspaceRoot = await openMemory(workspaceId, projectId);
  return readMemoryFile({ workspaceRoot, projectId, path: filePath });
}

export async function saveWorkspaceMemoryFile(workspaceId: string, userId: string, input: { projectId: string | null; path: string; content: string; baseHash: string }): Promise<MemoryFileContent> {
  const workspaceRoot = await openMemory(workspaceId, input.projectId);
  // Whatever changed before this edit gets its own step, so the edit can be undone on its own.
  await saveMemoryHistoryQuietly(workspaceId, { source: "outside", title: "Other changes" });
  const saved = await writeMemoryFile({ workspaceRoot, projectId: input.projectId, path: input.path }, input.content, input.baseHash);
  await saveMemoryHistoryQuietly(workspaceId, { source: "user", title: `Edited ${saved.path}`, userId, projectId: input.projectId });
  return saved;
}
