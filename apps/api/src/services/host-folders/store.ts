import {
  isAbsoluteHostFolderPath,
  normalizeTaskExecutionTarget,
  type HostFolderLink,
  type TaskExecutionTarget
} from "@meowbert/shared";
import { query } from "../../lib/db.js";
import type { TaskMessageAttachment } from "../tasks/task-service/shared.js";

interface HostFolderLinkRow {
  id: string;
  workspace_id: string;
  environment_id: string;
  task_id: string | null;
  device_id: string;
  device_name: string | null;
  grant_id: string;
  name: string;
  host_path: string;
  created_at: Date | string;
}

function mapHostFolderLinkRow(row: HostFolderLinkRow): HostFolderLink {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    environmentId: row.environment_id,
    taskId: row.task_id,
    deviceId: row.device_id,
    deviceName: row.device_name,
    grantId: row.grant_id,
    name: row.name,
    hostPath: row.host_path,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at)
  };
}

export async function assertOwnedActiveDevice(deviceId: string, userId: string): Promise<{ id: string; name: string }> {
  const result = await query<{ id: string; name: string }>(
    `SELECT id, name
       FROM devices
      WHERE id = $1
        AND user_id = $2
        AND revoked_at IS NULL`,
    [deviceId, userId]
  );
  const device = result.rows[0];
  if (!device) {
    throw Object.assign(
      new Error("Selected device is not registered for local execution under your account."),
      { statusCode: 400 }
    );
  }
  return device;
}

export async function listProjectContextHostFolders(environmentId: string): Promise<HostFolderLink[]> {
  const result = await query<HostFolderLinkRow>(
    `SELECT h.id, h.workspace_id, h.environment_id, h.task_id, h.device_id, d.name AS device_name,
            h.grant_id, h.name, h.host_path, h.created_at
       FROM host_folder_links h
       LEFT JOIN devices d ON d.id = h.device_id
      WHERE h.environment_id = $1
        AND h.task_id IS NULL
      ORDER BY h.name ASC, h.id ASC`,
    [environmentId]
  );
  return result.rows.map(mapHostFolderLinkRow);
}

export async function upsertProjectContextHostFolder(input: {
  workspaceId: string;
  environmentId: string;
  deviceId: string;
  grantId: string;
  name: string;
  hostPath: string;
  userId: string;
}): Promise<HostFolderLink> {
  const device = await assertOwnedActiveDevice(input.deviceId, input.userId);
  const result = await query<Omit<HostFolderLinkRow, "device_name">>(
    `INSERT INTO host_folder_links (
       workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_by_user_id
     )
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)
     ON CONFLICT (environment_id, device_id, host_path) WHERE task_id IS NULL
     DO UPDATE SET
       grant_id = EXCLUDED.grant_id,
       name = EXCLUDED.name,
       created_by_user_id = EXCLUDED.created_by_user_id
     RETURNING id, workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_at`,
    [
      input.workspaceId,
      input.environmentId,
      input.deviceId,
      input.grantId,
      input.name.trim(),
      input.hostPath.trim(),
      input.userId
    ]
  );
  return mapHostFolderLinkRow({ ...result.rows[0], device_name: device.name });
}

export async function deleteProjectContextHostFolder(environmentId: string, linkId: string): Promise<boolean> {
  const result = await query<{ id: string }>(
    `DELETE FROM host_folder_links
      WHERE id = $1
        AND environment_id = $2
        AND task_id IS NULL
      RETURNING id`,
    [linkId, environmentId]
  );
  return (result.rowCount ?? 0) > 0;
}

export interface HostFolderAttachmentRecord {
  deviceId: string;
  grantId: string;
  name: string;
  hostPath: string;
}

export function extractHostFolderAttachments(
  attachments?: TaskMessageAttachment[] | null
): HostFolderAttachmentRecord[] {
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return [];
  }
  const items: HostFolderAttachmentRecord[] = [];
  for (const attachment of attachments) {
    if (
      attachment.kind !== "host_folder"
      || !attachment.deviceId
      || !attachment.grantId
      || !isAbsoluteHostFolderPath(attachment.content)
    ) {
      continue;
    }
    items.push({
      deviceId: attachment.deviceId,
      grantId: attachment.grantId,
      name: attachment.label.trim(),
      hostPath: attachment.content.trim()
    });
  }
  return items;
}

export async function validateTaskHostFolderAttachments(input: {
  userId: string;
  executionTarget?: TaskExecutionTarget | null;
  taskIdForTargetLookup?: string;
  attachments?: TaskMessageAttachment[] | null;
}): Promise<string | null> {
  const folders = extractHostFolderAttachments(input.attachments);
  if (folders.length === 0) {
    return null;
  }

  let target = input.executionTarget ?? null;
  if (!target && input.taskIdForTargetLookup) {
    const taskRes = await query<{ execution_target: unknown }>(
      `SELECT execution_target FROM tasks WHERE id = $1`,
      [input.taskIdForTargetLookup]
    );
    target = normalizeTaskExecutionTarget(taskRes.rows[0]?.execution_target);
  }

  if (!target || target.kind !== "local") {
    return "Host folder attachments require local execution on the selected device.";
  }

  for (const folder of folders) {
    if (folder.deviceId !== target.deviceId) {
      return "Host folder attachments must belong to the task's local execution device.";
    }
  }

  const deviceRes = await query<{ id: string }>(
    `SELECT id
       FROM devices
      WHERE id = $1
        AND user_id = $2
        AND revoked_at IS NULL`,
    [target.deviceId, input.userId]
  );
  if ((deviceRes.rowCount ?? 0) === 0) {
    return "Selected local device is unavailable under your account.";
  }

  return null;
}

export async function upsertTaskHostFolderAttachmentsInTx(
  client: { query: (text: string, params?: unknown[]) => Promise<unknown> },
  input: {
    workspaceId: string;
    environmentId: string;
    taskId: string;
    userId?: string | null;
    attachments?: TaskMessageAttachment[] | null;
  }
): Promise<void> {
  const folders = extractHostFolderAttachments(input.attachments);
  if (folders.length === 0) {
    return;
  }

  for (const folder of folders) {
    await client.query(
      `INSERT INTO host_folder_links (
         workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_by_user_id
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (task_id, device_id, host_path) WHERE task_id IS NOT NULL
       DO UPDATE SET
         grant_id = EXCLUDED.grant_id,
         name = EXCLUDED.name,
         created_by_user_id = EXCLUDED.created_by_user_id`,
      [
        input.workspaceId,
        input.environmentId,
        input.taskId,
        folder.deviceId,
        folder.grantId,
        folder.name,
        folder.hostPath,
        input.userId ?? null
      ]
    );
  }
}

export async function upsertTaskHostFolderAttachments(input: {
  workspaceId: string;
  environmentId: string;
  taskId: string;
  userId?: string | null;
  attachments?: TaskMessageAttachment[] | null;
}): Promise<void> {
  await upsertTaskHostFolderAttachmentsInTx({ query }, input);
}
