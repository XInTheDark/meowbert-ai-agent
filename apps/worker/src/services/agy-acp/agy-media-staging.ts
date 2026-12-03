import fs from "node:fs/promises";
import path from "node:path";
import type { BridgeMcpContentBlock, BridgeMcpToolResult } from "@meowbert/run-executor/bridge/index";

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/svg+xml": "svg"
};

function imageExtensionForMime(mimeType: string): string {
  return IMAGE_EXTENSIONS[mimeType.toLowerCase()] ?? "bin";
}

function sanitizeAttachmentFileName(uri: string, mimeType: string): string {
  const rawName = uri.split("/").pop() ?? "";
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    decoded = rawName;
  }
  const cleaned = path.basename(decoded).replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  if (cleaned) return cleaned;
  return mimeType.toLowerCase() === "application/pdf" ? "attachment.pdf" : "attachment.bin";
}

function hasBinaryMediaBlocks(content: readonly BridgeMcpContentBlock[]): boolean {
  return content.some((block) => block.type === "image" || block.type === "resource");
}

// Stages inline MCP image/PDF payloads into the run's isolated media directory so Antigravity
// can inspect them reliably via native read_file instead of relying on inline MCP binary blocks.
export async function stageAgyBridgeMedia(
  mediaDir: string,
  result: BridgeMcpToolResult,
  nextIndex: () => number
): Promise<BridgeMcpToolResult> {
  if (!hasBinaryMediaBlocks(result.content)) {
    return result;
  }

  await fs.mkdir(mediaDir, { recursive: true, mode: 0o700 });
  const transformed: BridgeMcpContentBlock[] = [];

  for (const block of result.content) {
    if (block.type === "text") {
      transformed.push(block);
      continue;
    }

    const seq = String(nextIndex()).padStart(3, "0");
    if (block.type === "image") {
      const ext = imageExtensionForMime(block.mimeType);
      const filePath = path.join(mediaDir, `media-${seq}.${ext}`);
      await fs.writeFile(filePath, Buffer.from(block.data, "base64"), { mode: 0o600 });
      transformed.push({
        type: "text",
        text: `[Staged image (${block.mimeType}): ${filePath} — call read_file on this path to view it.]`
      });
      continue;
    }

    const fileName = sanitizeAttachmentFileName(block.resource.uri, block.resource.mimeType);
    const filePath = path.join(mediaDir, `media-${seq}-${fileName}`);
    await fs.writeFile(filePath, Buffer.from(block.resource.blob, "base64"), { mode: 0o600 });
    transformed.push({
      type: "text",
      text: `[Staged attachment (${block.resource.mimeType}): ${filePath} — call read_file on this path to inspect it.]`
    });
  }

  return {
    ...result,
    content: transformed
  };
}
