import {
  isAbsoluteHostFolderPath,
  normalizeTaskExecutionTarget,
  type HostFolderLink,
  type TaskExecutionTarget
} from "@meowbert/shared";
import { query, withTransaction } from "../../lib/db.js";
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

export async function listWorkspaceContextHostFolders(workspaceId: string): Promise<HostFolderLink[]> {
  const result = await query<HostFolderLinkRow>(
    `SELECT h.id, h.workspace_id, h.environment_id, h.task_id, h.device_id, d.name AS device_name,
            h.grant_id, h.name, h.host_path, h.created_at
       FROM host_folder_links h
       LEFT JOIN devices d ON d.id = h.device_id
      WHERE h.workspace_id = $1
        AND h.task_id IS NULL
      ORDER BY h.name ASC, h.id ASC`,
    [workspaceId]
  );
  return result.rows.map(mapHostFolderLinkRow);
}

export async function findActiveWorkspaceContextHostFolder(input: {
  workspaceId: string;
  deviceId: string;
  hostPath: string;
}): Promise<{ link: HostFolderLink; projectName: string } | null> {
  const result = await query<HostFolderLinkRow & { project_name: string }>(
    `SELECT h.id, h.workspace_id, h.environment_id, h.task_id, h.device_id, d.name AS device_name,
            h.grant_id, h.name, h.host_path, h.created_at, e.name AS project_name
       FROM host_folder_links h
       JOIN environments e ON e.id = h.environment_id
       LEFT JOIN devices d ON d.id = h.device_id
      WHERE h.workspace_id = $1
        AND h.device_id = $2
        AND h.host_path = $3
        AND h.task_id IS NULL
        AND e.status <> 'archived'
      ORDER BY e.updated_at DESC, h.created_at DESC
      LIMIT 1`,
    [input.workspaceId, input.deviceId, input.hostPath.trim()]
  );
  const row = result.rows[0];
  return row ? { link: mapHostFolderLinkRow(row), projectName: row.project_name } : null;
}

export async function moveProjectContextHostFolder(input: {
  workspaceId: string;
  sourceEnvironmentId: string;
  targetEnvironmentId: string;
  linkId: string;
  userId: string;
}): Promise<HostFolderLink | null> {
  return withTransaction(async (client) => {
    const targetEnv = await client.query<{ id: string }>(
      `SELECT id FROM environments WHERE id = $1 AND workspace_id = $2`,
      [input.targetEnvironmentId, input.workspaceId]
    );
    if ((targetEnv.rowCount ?? 0) === 0) {
      throw Object.assign(new Error("Target project was not found in this workspace."), { statusCode: 404 });
    }

    const sourceRes = await client.query<HostFolderLinkRow>(
      `SELECT h.id, h.workspace_id, h.environment_id, h.task_id, h.device_id, d.name AS device_name,
              h.grant_id, h.name, h.host_path, h.created_at
         FROM host_folder_links h
         LEFT JOIN devices d ON d.id = h.device_id
        WHERE h.id = $1
          AND h.environment_id = $2
          AND h.workspace_id = $3
          AND h.task_id IS NULL
        FOR UPDATE OF h`,
      [input.linkId, input.sourceEnvironmentId, input.workspaceId]
    );
    const source = sourceRes.rows[0];
    if (!source) {
      return null;
    }
    if (input.sourceEnvironmentId === input.targetEnvironmentId) {
      return mapHostFolderLinkRow(source);
    }

    const existingTarget = await client.query<Omit<HostFolderLinkRow, "device_name">>(
      `SELECT id, workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_at
         FROM host_folder_links
        WHERE environment_id = $1
          AND device_id = $2
          AND host_path = $3
          AND task_id IS NULL
        FOR UPDATE`,
      [input.targetEnvironmentId, source.device_id, source.host_path]
    );

    let movedRow: Omit<HostFolderLinkRow, "device_name">;
    if (existingTarget.rows[0]) {
      const updated = await client.query<Omit<HostFolderLinkRow, "device_name">>(
        `UPDATE host_folder_links
            SET grant_id = $2,
                name = $3,
                created_by_user_id = $4
          WHERE id = $1
          RETURNING id, workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_at`,
        [existingTarget.rows[0].id, source.grant_id, source.name, input.userId]
      );
      await client.query(`DELETE FROM host_folder_links WHERE id = $1`, [source.id]);
      movedRow = updated.rows[0];
    } else {
      const updated = await client.query<Omit<HostFolderLinkRow, "device_name">>(
        `UPDATE host_folder_links
            SET environment_id = $2
          WHERE id = $1
          RETURNING id, workspace_id, environment_id, task_id, device_id, grant_id, name, host_path, created_at`,
        [source.id, input.targetEnvironmentId]
      );
      movedRow = updated.rows[0];
    }

    await client.query(
      `UPDATE environments SET updated_at = now() WHERE id = ANY($1::uuid[])`,
      [[input.sourceEnvironmentId, input.targetEnvironmentId]]
    );

    return mapHostFolderLinkRow({ ...movedRow, device_name: source.device_name });
  });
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
