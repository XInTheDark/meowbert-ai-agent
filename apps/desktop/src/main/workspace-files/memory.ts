import { createDefaultProjectSuggestedActions, type WorkspaceFileLocation, type WorkspaceFilesRequest } from "@meowbert/shared";
import { listMemoryFiles, readMemoryFile, writeMemoryFile } from "@meowbert/shared/memory-files";
import { readProjectMemoryMainFile, readWorkspaceMemoryMainFile } from "@meowbert/run-executor/memory/main-files";
import type { deviceFileContext } from "./service";

type DeviceContext = NonNullable<Awaited<ReturnType<typeof deviceFileContext>>>;

async function checkProject(context: DeviceContext, projectId: string | null): Promise<string | null> {
  if (!projectId) return null;
  const location = await context.api.request<WorkspaceFileLocation>("/api/workspace-files/location?projectId=" + encodeURIComponent(projectId));
  if (location.workspaceId !== context.location.workspaceId) throw new Error("Project is not in this workspace.");
  return projectId;
}

// Creates MEMORY.md for the scope if needed, as a run would.
async function ensureMainFiles(context: DeviceContext, projectId: string | null) {
  const workspace = await readWorkspaceMemoryMainFile(context.workspaceRoot);
  const project = projectId ? await readProjectMemoryMainFile({ workspaceRoot: context.workspaceRoot, projectId }) : null;
  return { workspace, project };
}

async function readDeviceMemory(context: DeviceContext) {
  const empty = { actions: createDefaultProjectSuggestedActions(), latestRefresh: null, recentRefreshes: [] };
  if (!context.location.memoryEnabled) return { enabled: false, workspace: null, project: null, ...empty };
  const projectId = await checkProject(context, context.url.searchParams.get("projectId"));
  return { enabled: true, suggestedActionsEnabled: false, ...await ensureMainFiles(context, projectId), ...empty };
}

async function openDeviceMemory(context: DeviceContext, projectId: string | null): Promise<string | null> {
  if (!context.location.memoryEnabled) throw new Error("Memory is disabled for this workspace.");
  const checked = await checkProject(context, projectId);
  await ensureMainFiles(context, checked);
  return checked;
}

// The Memory page's file requests for a workspace whose files are on this device.
export async function handleDeviceMemory(context: DeviceContext, request: WorkspaceFilesRequest): Promise<{ handled: boolean; value?: unknown }> {
  const route = context.url.pathname.match(/\/memory(\/files(\/content)?)?$/);
  if (!route) return { handled: false };
  const workspaceRoot = context.workspaceRoot;
  const query = context.url.searchParams;
  if (!route[1] && request.method === "GET") return { handled: true, value: await readDeviceMemory(context) };
  if (route[1] && !route[2] && request.method === "GET") {
    const projectId = await openDeviceMemory(context, query.get("projectId"));
    return { handled: true, value: { files: await listMemoryFiles(workspaceRoot, projectId) } };
  }
  if (route[2] && request.method === "GET") {
    const projectId = await openDeviceMemory(context, query.get("projectId"));
    return { handled: true, value: { file: await readMemoryFile({ workspaceRoot, projectId, path: query.get("path") ?? "" }) } };
  }
  if (route[2] && request.method === "PUT") {
    const body = request.body as { projectId?: unknown; path?: unknown; content?: unknown; baseHash?: unknown };
    if (typeof body?.path !== "string" || typeof body.content !== "string" || typeof body.baseHash !== "string") throw new Error("Nothing to save.");
    const projectId = await openDeviceMemory(context, typeof body.projectId === "string" ? body.projectId : null);
    return { handled: true, value: { file: await writeMemoryFile({ workspaceRoot, projectId, path: body.path }, body.content, body.baseHash) } };
  }
  return { handled: false };
}
