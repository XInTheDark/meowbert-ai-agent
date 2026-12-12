import path from "node:path";
import type { ResponseFunctionToolCall } from "openai/resources/responses/responses";
import {
  SEARCH_DRIVE_FOLDER_TOOL_NAME,
  searchDriveFolderArgumentsSchema
} from "../../agent-tools/index.js";
import type { TaskLiveSyncFileSummary } from "../../agent/live-sync-types.js";
import { parseToolArguments } from "../../agent/utils.js";
import { finishBuiltinToolFailure, finishBuiltinToolSuccess, startBuiltinToolExecution } from "../events.js";
import { toolErrorResult, type ToolCallResult } from "../tool-call-result.js";
import type { ToolDispatchContext, ToolDispatchState } from "../types.js";
import { rethrowIfTaskCancelled } from "../utils.js";

const DEFAULT_SEARCH_LIMIT = 25;

export function resolveLiveSyncSearchFolder(
  liveSyncFiles: TaskLiveSyncFileSummary[],
  requestedPath: string
): { link: TaskLiveSyncFileSummary; subfolder: string | null } | null {
  const normalized = requestedPath.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
  const matches = liveSyncFiles
    .filter((file) => file.provider === "google-drive" && file.linkKind === "folder")
    .filter((file) => normalized === file.taskRelativePath || normalized.startsWith(`${file.taskRelativePath}/`))
    .sort((left, right) => right.taskRelativePath.length - left.taskRelativePath.length);
  const link = matches[0];
  if (!link) {
    return null;
  }
  return { link, subfolder: normalized.slice(link.taskRelativePath.length + 1) || null };
}

// A folder of the workspace's own files, when those are stored on Google Drive. Relative paths
// are taken from the task directory. The control plane checks the folder again.
export function resolveStorageSearchFolder(
  ctx: Pick<ToolDispatchContext, "driveStorageSearch" | "taskDir" | "workspaceRoot" | "envRoot">,
  requestedPath: string
): string | null {
  if (ctx.driveStorageSearch !== true) return null;
  const folder = path.resolve(ctx.taskDir, requestedPath.trim());
  const isInside = (root: string) => {
    const relative = path.relative(root, folder);
    return root !== "" && (relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative)));
  };
  return isInside(ctx.workspaceRoot) || isInside(ctx.envRoot) ? folder : null;
}

export async function handleSearchDriveFolder(
  outputItem: ResponseFunctionToolCall,
  ctx: ToolDispatchContext,
  state: ToolDispatchState
): Promise<ToolCallResult> {
  await ctx.assertNotCancelled();
  const parsed = parseToolArguments(SEARCH_DRIVE_FOLDER_TOOL_NAME, outputItem.arguments, searchDriveFolderArgumentsSchema);
  if (!parsed.ok) {
    return toolErrorResult(parsed.error);
  }

  const args = parsed.value;
  const link = resolveLiveSyncSearchFolder(ctx.liveSyncFiles, args.path);
  const storageFolder = link ? null : resolveStorageSearchFolder(ctx, args.path);
  if (!link && !storageFolder) {
    return toolErrorResult(ctx.driveStorageSearch === true
      ? "That path is not inside the workspace, the project, or a linked Google Drive folder."
      : "That path is not inside a linked Google Drive folder. Use list_live_sync_files to see the linked folders.");
  }
  const target = link
    ? { taskRelativePath: link.link.taskRelativePath, subfolder: link.subfolder, scope: "link" as const }
    : { taskRelativePath: storageFolder!, subfolder: null, scope: "storage" as const };
  const query = args.query?.trim() || null;
  const execution = await startBuiltinToolExecution(ctx, state, outputItem, {
    inputLabel: "Search",
    inputText: query ? `${args.path.trim()}: ${query}` : args.path.trim()
  });

  try {
    const result = await ctx.control.platform.liveSyncFolderSearch({
      ...target,
      depth: args.depth ?? 0,
      ...(args.timeout_seconds ? { timeoutSeconds: args.timeout_seconds } : {}),
      filters: {
        query,
        match: args.match ?? "full_text",
        fileTypes: args.file_types ?? [],
        modifiedAfter: args.modified_after ?? null,
        modifiedBefore: args.modified_before ?? null,
        extraQuery: args.extra_query?.trim() || null,
        orderBy: args.order_by ?? "relevance",
        limit: args.limit ?? DEFAULT_SEARCH_LIMIT
      }
    });
    return await finishBuiltinToolSuccess(ctx, execution, result, {
      eventPayload: { path: result.folder, resultCount: result.items.length }
    });
  } catch (err) {
    rethrowIfTaskCancelled(err);
    const message = err instanceof Error ? err.message : String(err);
    return finishBuiltinToolFailure(ctx, execution, `Failed to search live sync folder: ${message}`);
  }
}
