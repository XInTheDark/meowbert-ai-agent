import fs from "node:fs/promises";

const CHUNK_BYTES = 64 * 1024;
const DEFAULT_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Reads the last `maxLines` lines of a file by reading backwards from its end, so the cost follows
 * the tail asked for instead of the file's size. Stops after `maxBytes`. A missing file reads as "".
 */
export async function readFileTail(filePath: string, maxLines: number, maxBytes = DEFAULT_MAX_BYTES): Promise<string> {
  const handle = await fs.open(filePath, "r").catch(() => null);
  if (!handle) return "";
  try {
    const { size } = await handle.stat();
    const chunks: Buffer[] = [];
    let position = size;
    let newlines = 0;
    let bytesTaken = 0;
    // One newline more than the lines wanted marks where the earliest wanted line begins.
    while (position > 0 && newlines <= maxLines && bytesTaken < maxBytes) {
      const length = Math.min(CHUNK_BYTES, position, maxBytes - bytesTaken);
      position -= length;
      const chunk = await readFully(handle, position, length);
      chunks.unshift(chunk);
      bytesTaken += chunk.length;
      for (const byte of chunk) if (byte === 10) newlines++;
    }
    const text = Buffer.concat(chunks).toString("utf8");
    if (position === 0) return text;
    // The first line read is partial (and may start mid-character): drop it.
    const firstBreak = text.indexOf("\n");
    return firstBreak === -1 ? text : text.slice(firstBreak + 1);
  } finally {
    await handle.close();
  }
}

async function readFully(handle: fs.FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let filled = 0;
  while (filled < length) {
    const { bytesRead } = await handle.read(buffer, filled, length - filled, position + filled);
    if (bytesRead === 0) break;
    filled += bytesRead;
  }
  return buffer.subarray(0, filled);
}

/** The last `lineLimit` lines of `text`, ignoring one trailing line break. */
export function lastLines(text: string, lineLimit: number): string {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines.slice(-lineLimit).join("\n");
}
