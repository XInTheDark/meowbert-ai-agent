import { z } from "zod";

export const HOST_FOLDER_ENTRY_PREFIX = "host-folder:";

export interface DesktopPickedHostFolder {
  deviceId: string;
  grantId: string;
  name: string;
  hostPath: string;
}

export interface HostFolderLink {
  id: string;
  workspaceId: string;
  environmentId: string;
  taskId: string | null;
  deviceId: string;
  deviceName: string | null;
  grantId: string;
  name: string;
  hostPath: string;
  createdAt: string;
}

export interface RunHostFolder {
  id: string;
  scope: "context" | "task";
  deviceId: string;
  deviceName: string | null;
  grantId: string;
  name: string;
  hostPath: string;
  status?: "mounted" | "skipped_other_device";
  mountedPath?: string;
}

export function buildHostFolderEntryPath(linkId: string): string {
  return `${HOST_FOLDER_ENTRY_PREFIX}${linkId}`;
}

export function parseHostFolderEntryPath(relativePath: string): string | null {
  return relativePath.startsWith(HOST_FOLDER_ENTRY_PREFIX)
    ? relativePath.slice(HOST_FOLDER_ENTRY_PREFIX.length) || null
    : null;
}

/** Validates an absolute POSIX or Windows path without control characters or traversal segments. */
export function isAbsoluteHostFolderPath(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 4096 || /[\0\r\n]/.test(trimmed)) {
    return false;
  }
  const isPosix = trimmed.startsWith("/");
  const isWindowsDrive = /^[a-zA-Z]:[\\/]/.test(trimmed);
  const isWindowsUnc = /^\\\\[^\\/\s]+\\[^\\/\s]+/.test(trimmed);
  if (!isPosix && !isWindowsDrive && !isWindowsUnc) {
    return false;
  }
  const segments = trimmed.split(/[\\/]+/);
  return !segments.includes("..");
}

export const hostFolderPathSchema = z
  .string()
  .trim()
  .min(1)
  .max(4096)
  .refine(isAbsoluteHostFolderPath, { message: "Host folder path must be an absolute path without '..' segments." });

export const createProjectHostFolderBodySchema = z
  .object({
    deviceId: z.string().uuid(),
    grantId: z.string().uuid(),
    name: z.string().trim().min(1).max(255),
    hostPath: hostFolderPathSchema
  })
  .strict();

export type CreateProjectHostFolderBody = z.infer<typeof createProjectHostFolderBodySchema>;

export const openWorkspaceHostFolderBodySchema = createProjectHostFolderBodySchema;
export type OpenWorkspaceHostFolderBody = z.infer<typeof openWorkspaceHostFolderBodySchema>;

export const moveProjectHostFolderBodySchema = z
  .object({
    targetProjectId: z.string().uuid()
  })
  .strict();

export type MoveProjectHostFolderBody = z.infer<typeof moveProjectHostFolderBodySchema>;
