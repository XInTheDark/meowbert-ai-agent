import { loadWorkspaceFileHost } from "../workspaces/workspace-file-host.js";
import { createDeviceLiveFolderAttachment } from "../source-file-links/device-live-folders.js";
import { requireWorkspaceFileFeature } from "../workspaces/workspace-file-host.js";
import { getSourceCatalogEntry, type SourceCatalogEntry } from "./source-catalog.js";
import { importWorkspaceSourceFileToEnvironment } from "./file-import.js";
import { createYoutubeMetadataNoteAttachment } from "./youtube-metadata.js";
import { createLiveSyncSourceAttachment } from "../source-file-links/service.js";
import { fetchGoogleDriveRemoteSnapshot } from "../source-file-links/google-drive-remote.js";
import type { SourceFileLinkSummary } from "../source-file-links/types.js";
import { createGoogleWorkspaceReferenceFile } from "./google-workspace/reference-files.js";
import { upsertGoogleWorkspaceProjectReference } from "./google-workspace/reference-allowlist.js";
import { isGoogleWorkspaceReferenceMimeType } from "./google-workspace/reference-types.js";

export type WorkspaceSourceAttachment =
  | {
      kind: "file";
      name: string;
      relativePath: string;
      sizeBytes: number | null;
      createdAt: string | null;
      modifiedAt: string | null;
      liveSync?: SourceFileLinkSummary;
      googleWorkspaceReference?: {
        direct: true;
        mimeType: string;
        webUrl: string | null;
      };
    }
  | {
      kind: "directory";
      name: string;
      relativePath: string;
      sizeBytes: number | null;
      createdAt: string | null;
      modifiedAt: string | null;
      liveSync?: SourceFileLinkSummary;
    }
  | {
      kind: "note";
      label: string;
      content: string;
      sizeBytes: null;
    };

export type WorkspaceSourceFileMode = "copy" | "live_sync";
export type GoogleWorkspaceAttachmentMode = "office" | "direct";

function requireSourceCatalogEntry(sourceId: string) {
  const source = getSourceCatalogEntry(sourceId);
  if (!source) {
    throw new Error(`Source not found: ${sourceId}`);
  }
  return source;
}

export interface AttachWorkspaceSourceInput {
  workspaceId: string;
  sourceId: string;
  actorUserId: string;
  environmentRootPath?: string | null;
  workspaceRootPath?: string | null;
  environmentId?: string | null;
  itemId?: string | null;
  url?: string | null;
  destinationPath?: string | null;
  createDirectories?: boolean;
  fileMode?: WorkspaceSourceFileMode;
  googleWorkspaceMode?: GoogleWorkspaceAttachmentMode;
  taskId?: string | null;
}

/** The project a file attachment lands in, and the trimmed source item it copies or links. */
interface ProjectAttachmentTarget {
  environmentId: string;
  environmentRootPath: string;
  workspaceRootPath: string;
  itemId: string;
}

async function attachNoteSource(source: SourceCatalogEntry, url: string | null | undefined): Promise<WorkspaceSourceAttachment> {
  const normalizedUrl = url?.trim();
  if (!normalizedUrl) {
    throw new Error("A URL is required to attach this source.");
  }

  if (source.provider === "youtube") {
    const note = await createYoutubeMetadataNoteAttachment({ url: normalizedUrl });
    return {
      kind: "note",
      label: note.label,
      content: note.content,
      sizeBytes: null
    };
  }

  throw new Error(`Source ${source.manifest.name} does not support note attachments.`);
}

function requireProjectAttachmentTarget(input: AttachWorkspaceSourceInput): ProjectAttachmentTarget {
  if (!input.environmentRootPath || !input.workspaceRootPath) {
    throw new Error("This source attachment requires a project destination.");
  }
  if (!input.environmentId) {
    throw new Error("This source attachment requires a project.");
  }
  if (!input.itemId?.trim()) {
    throw new Error("A source item is required.");
  }
  return {
    environmentId: input.environmentId,
    environmentRootPath: input.environmentRootPath,
    workspaceRootPath: input.workspaceRootPath,
    itemId: input.itemId.trim()
  };
}

/** Adds a reference file that opens a native Google Doc, Sheet or Slides file directly, without copying it. */
async function attachGoogleWorkspaceReference(
  source: SourceCatalogEntry,
  input: AttachWorkspaceSourceInput,
  target: ProjectAttachmentTarget
): Promise<WorkspaceSourceAttachment> {
  if (source.provider !== "google-drive") {
    throw new Error("Direct Google Workspace attachments require the Google Drive source.");
  }

  const remote = await fetchGoogleDriveRemoteSnapshot({
    workspaceId: input.workspaceId,
    sourceId: input.sourceId,
    itemId: target.itemId,
    requireWriteAccess: true
  });
  if (remote.kind !== "file" || !isGoogleWorkspaceReferenceMimeType(remote.mimeType)) {
    throw new Error("Only native Google Docs, Sheets, and Slides files can be attached directly.");
  }

  const file = await createGoogleWorkspaceReferenceFile({
    workspaceId: input.workspaceId,
    environmentId: target.environmentId,
    sourceId: input.sourceId,
    environmentRootPath: target.environmentRootPath,
    itemReference: target.itemId,
    name: remote.name,
    mimeType: remote.mimeType,
    webUrl: remote.webUrl,
    destinationPath: input.destinationPath ?? null,
    createDirectories: input.createDirectories
  });
  await upsertGoogleWorkspaceProjectReference({
    reference: file.reference,
    actorUserId: input.actorUserId
  });

  return {
    kind: "file",
    name: file.name,
    relativePath: file.relativePath,
    sizeBytes: file.sizeBytes,
    createdAt: file.createdAt,
    modifiedAt: file.modifiedAt,
    googleWorkspaceReference: {
      direct: true,
      mimeType: file.mimeType,
      webUrl: file.webUrl
    }
  };
}

function attachLiveSyncSource(
  source: SourceCatalogEntry,
  input: AttachWorkspaceSourceInput,
  target: ProjectAttachmentTarget
): Promise<WorkspaceSourceAttachment> {
  if (!source.supportsLiveSync) {
    throw new Error(`${source.manifest.name} does not support live sync attachments.`);
  }

  return createLiveSyncSourceAttachment({
    workspaceId: input.workspaceId,
    environmentId: target.environmentId,
    environmentRootPath: target.environmentRootPath,
    workspaceRootPath: target.workspaceRootPath,
    actorUserId: input.actorUserId,
    sourceId: input.sourceId,
    itemId: target.itemId,
    taskId: input.taskId ?? null,
    destinationPath: input.destinationPath ?? null,
    createDirectories: input.createDirectories
  });
}

async function attachSourceFileCopy(input: AttachWorkspaceSourceInput, target: ProjectAttachmentTarget): Promise<WorkspaceSourceAttachment> {
  const file = await importWorkspaceSourceFileToEnvironment({
    workspaceId: input.workspaceId,
    environmentRootPath: target.environmentRootPath,
    sourceId: input.sourceId,
    itemId: target.itemId,
    destinationPath: input.destinationPath ?? null,
    createDirectories: input.createDirectories
  });

  return {
    kind: "file",
    name: file.name,
    relativePath: file.relativePath,
    sizeBytes: file.sizeBytes,
    createdAt: file.createdAt,
    modifiedAt: file.modifiedAt
  };
}

/** Google Drive live folders on a device-hosted workspace sync through the device instead of the server. */
async function isDeviceLiveFolderAttachment(source: SourceCatalogEntry, input: AttachWorkspaceSourceInput): Promise<boolean> {
  return source.provider === "google-drive" && input.fileMode === "live_sync"
    && (await loadWorkspaceFileHost(input.workspaceId)).kind === "device";
}

export async function attachWorkspaceSource(input: AttachWorkspaceSourceInput): Promise<WorkspaceSourceAttachment> {
  const source = requireSourceCatalogEntry(input.sourceId);
  if (source.attachmentMode === "note") {
    return attachNoteSource(source, input.url);
  }

  if (await isDeviceLiveFolderAttachment(source, input)) {
    if (!input.environmentId || !input.itemId) throw new Error("A project and source folder are required.");
    return createDeviceLiveFolderAttachment({ ...input, environmentId: input.environmentId, itemId: input.itemId });
  }
  await requireWorkspaceFileFeature(input.workspaceId, "linkedSources");
  const target = requireProjectAttachmentTarget(input);

  if (input.googleWorkspaceMode === "direct") {
    return attachGoogleWorkspaceReference(source, input, target);
  }
  return (input.fileMode ?? "copy") === "live_sync"
    ? attachLiveSyncSource(source, input, target)
    : attachSourceFileCopy(input, target);
}
