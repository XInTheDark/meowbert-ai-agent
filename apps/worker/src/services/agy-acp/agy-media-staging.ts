import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { StageNativeFileInput, StagedNativeFile } from "@meowbert/run-executor/agent/ports/model-gateway";
import type { BridgeMcpContentBlock, BridgeMcpToolResult } from "@meowbert/run-executor/bridge/index";

const MIME_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
  "image/avif": "avif",
  "image/heic": "heic",
  "image/tiff": "tiff",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/flac": "flac",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/webm": "webm",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
  "video/x-msvideo": "avi",
  "text/plain": "txt",
  "text/markdown": "md",
  "text/csv": "csv",
  "text/html": "html",
  "application/json": "json",
  "application/xml": "xml"
};

function extensionForMime(mimeType: string | null | undefined): string {
  if (!mimeType) return "bin";
  return MIME_EXTENSIONS[mimeType.toLowerCase()] ?? "bin";
}

function sanitizeAttachmentFileName(rawPathOrUri: string, mimeType: string | null | undefined): string {
  const rawName = rawPathOrUri.split("/").pop() ?? "";
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    decoded = rawName;
  }
  const cleaned = path.basename(decoded).replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  const ext = extensionForMime(mimeType);
  if (cleaned) {
    if (!path.extname(cleaned) && ext !== "bin") return `${cleaned}.${ext}`;
    return cleaned;
  }
  return `attachment.${ext}`;
}

function hasBinaryMediaBlocks(content: readonly BridgeMcpContentBlock[]): boolean {
  return content.some((block) => block.type === "image" || block.type === "resource");
}

function hashMediaPayload(kind: string, mimeType: string, base64: string): string {
  return `${kind}:${mimeType.toLowerCase()}:${createHash("sha256").update(base64).digest("hex")}`;
}

export interface StageAgyMediaOptions {
  ensureDir?: boolean;
  blobCache?: Map<string, string>;
}

// Stages inline MCP binary payloads (image, PDF, audio, video, etc.) into the run's isolated
// media directory so Antigravity can inspect them reliably via native read_file.
export async function stageAgyBridgeMedia(
  mediaDir: string,
  result: BridgeMcpToolResult,
  nextIndex: () => number,
  options?: StageAgyMediaOptions
): Promise<BridgeMcpToolResult> {
  if (!hasBinaryMediaBlocks(result.content)) {
    return result;
  }

  if (options?.ensureDir !== false) {
    await fs.mkdir(mediaDir, { recursive: true, mode: 0o700 });
  }

  const blobCache = options?.blobCache;
  const writes: Array<Promise<void>> = [];
  const transformed: BridgeMcpContentBlock[] = [];

  for (const block of result.content) {
    if (block.type === "text") {
      transformed.push(block);
      continue;
    }

    if (block.type === "image") {
      const cacheKey = blobCache ? hashMediaPayload("image", block.mimeType, block.data) : null;
      let filePath = cacheKey ? blobCache?.get(cacheKey) : undefined;
      if (!filePath) {
        const seq = String(nextIndex()).padStart(3, "0");
        const ext = extensionForMime(block.mimeType);
        filePath = path.join(mediaDir, `media-${seq}.${ext}`);
        if (cacheKey) blobCache?.set(cacheKey, filePath);
        const bytes = Buffer.from(block.data, "base64");
        writes.push(fs.writeFile(filePath, bytes, { mode: 0o600 }));
      }
      transformed.push({
        type: "text",
        text: `[Staged image (${block.mimeType}): ${filePath} — call read_file on this path to view it.]`
      });
      continue;
    }

    const cacheKey = blobCache ? hashMediaPayload("resource", block.resource.mimeType, block.resource.blob) : null;
    let filePath = cacheKey ? blobCache?.get(cacheKey) : undefined;
    if (!filePath) {
      const seq = String(nextIndex()).padStart(3, "0");
      const fileName = sanitizeAttachmentFileName(block.resource.uri, block.resource.mimeType);
      filePath = path.join(mediaDir, `media-${seq}-${fileName}`);
      if (cacheKey) blobCache?.set(cacheKey, filePath);
      const bytes = Buffer.from(block.resource.blob, "base64");
      writes.push(fs.writeFile(filePath, bytes, { mode: 0o600 }));
    }
    transformed.push({
      type: "text",
      text: `[Staged attachment (${block.resource.mimeType}): ${filePath} — call read_file on this path to inspect it.]`
    });
  }

  if (writes.length > 0) {
    await Promise.all(writes);
  }

  return {
    ...result,
    content: transformed
  };
}

export interface StageAgyLocalFileOptions {
  ensureDir?: boolean;
  localFileCache?: Map<string, string>;
}

// Copies a validated workspace file directly into the session's isolated media directory without
// base64 encoding/decoding, deduplicating unchanged files within the session.
export async function stageAgyLocalFile(
  mediaDir: string,
  input: StageNativeFileInput,
  nextIndex: () => number,
  options?: StageAgyLocalFileOptions
): Promise<StagedNativeFile> {
  const cacheKey = `${input.sourcePath}\0${input.sizeBytes}\0${input.mtimeMs}`;
  const cachedPath = options?.localFileCache?.get(cacheKey);
  if (cachedPath) {
    return { stagedPath: cachedPath, mimeType: input.mimeType, sizeBytes: input.sizeBytes };
  }

  if (options?.ensureDir !== false) {
    await fs.mkdir(mediaDir, { recursive: true, mode: 0o700 });
  }
  const seq = String(nextIndex()).padStart(3, "0");
  const fileName = sanitizeAttachmentFileName(input.fileName, input.mimeType);
  const stagedPath = path.join(mediaDir, `file-${seq}-${fileName}`);
  await fs.copyFile(input.sourcePath, stagedPath);
  await fs.chmod(stagedPath, 0o600);
  options?.localFileCache?.set(cacheKey, stagedPath);
  return { stagedPath, mimeType: input.mimeType, sizeBytes: input.sizeBytes };
}
