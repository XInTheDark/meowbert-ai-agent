import { createHash } from "node:crypto";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { WORKSPACE_MEMORY_DIRNAME } from "@meowbert/shared";
import { isMemoryHistoryExcluded } from "@meowbert/shared/memory-history";
import { getOpenAiClient } from "@meowbert/run-executor/agent/openai-client";
import { buildChunkContext, chunkMemoryFile } from "./chunking.js";
import {
  MEMORY_BINARY_SAMPLE_BYTES,
  MEMORY_EMBED_BATCH_SIZE,
  pathExists,
  type MemoryChunk,
  type MemoryIndexRow,
  type MemoryTrackedFile,
  type PersistedMemoryFileRecord,
  type ResolvedMemoryEmbeddingConfig
} from "./shared.js";

export function isLikelyBinaryBuffer(buffer: Buffer): boolean {
  if (buffer.length === 0) {
    return false;
  }

  if (
    buffer.length >= 2
    && ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff))
  ) {
    return false;
  }

  let suspiciousBytes = 0;
  for (const byte of buffer.values()) {
    if (byte === 0) {
      return true;
    }

    const isAllowedWhitespace = byte === 9 || byte === 10 || byte === 12 || byte === 13;
    const isControlCharacter = byte < 32 || byte === 127;
    if (isControlCharacter && !isAllowedWhitespace) {
      suspiciousBytes += 1;
    }
  }

  return suspiciousBytes / buffer.length > 0.1;
}

async function isSupportedMemoryFile(absolutePath: string): Promise<boolean> {
  const handle = await fsPromises.open(absolutePath, "r");
  try {
    const sample = Buffer.alloc(MEMORY_BINARY_SAMPLE_BYTES);
    const { bytesRead } = await handle.read(sample, 0, sample.length, 0);
    if (bytesRead <= 0) {
      return false;
    }

    return !isLikelyBinaryBuffer(sample.subarray(0, bytesRead));
  } finally {
    await handle.close();
  }
}

async function hashFile(filePath: string): Promise<string> {
  const buffer = await fsPromises.readFile(filePath);
  return createHash("sha256").update(buffer).digest("hex");
}

// A file written within this long of being hashed may have changed again without moving its mtime
// (coarse mtimes on network storage, clock skew between hosts), so its hash is not reused.
const MEMORY_HASH_SETTLE_MS = 10_000;

// Memory can be on network storage, so a file whose size and mtime match the last scan keeps its
// recorded hash instead of being read again.
function reusableHash(
  previous: PersistedMemoryFileRecord | undefined,
  stats: { size: number; mtimeMs: number }
): PersistedMemoryFileRecord | null {
  if (!previous || previous.sizeBytes !== stats.size || previous.modifiedAtMs !== stats.mtimeMs) return null;
  if (typeof previous.hashedAtMs !== "number" || previous.hashedAtMs - previous.modifiedAtMs < MEMORY_HASH_SETTLE_MS) return null;
  return previous;
}

// One file of the Memory folder as it is on storage, or null when it is not indexed (empty, binary).
export async function trackMemoryFile(
  rootDir: string,
  absolutePath: string,
  previousFiles: Record<string, PersistedMemoryFileRecord>
): Promise<MemoryTrackedFile | null> {
  const stats = await fsPromises.stat(absolutePath);
  if (!stats.isFile() || stats.size <= 0) {
    return null;
  }

  const relativeInsideMemory = path.relative(rootDir, absolutePath).split(path.sep).join("/");
  const relativePath = `${WORKSPACE_MEMORY_DIRNAME}/${relativeInsideMemory}`;
  const reused = reusableHash(previousFiles[relativePath], stats);
  if (!reused && !(await isSupportedMemoryFile(absolutePath))) {
    return null;
  }

  return {
    absolutePath,
    relativePath,
    sha256: reused?.sha256 ?? await hashFile(absolutePath),
    sizeBytes: stats.size,
    modifiedAtMs: stats.mtimeMs,
    hashedAtMs: reused?.hashedAtMs ?? Date.now()
  };
}

async function scanMemoryFilesRecursive(
  rootDir: string,
  currentDir: string,
  results: MemoryTrackedFile[],
  previousFiles: Record<string, PersistedMemoryFileRecord>
): Promise<void> {
  const entries = await fsPromises.readdir(currentDir, { withFileTypes: true });

  for (const entry of entries) {
    const absolutePath = path.resolve(currentDir, entry.name);
    const insideMemory = path.relative(rootDir, absolutePath).split(path.sep).join("/");

    if (entry.isDirectory()) {
      // Search covers what Memory history keeps. The rule is asked about a file inside the folder,
      // so a left-out folder is never opened.
      if (!isMemoryHistoryExcluded(`${insideMemory}/file`)) {
        await scanMemoryFilesRecursive(rootDir, absolutePath, results, previousFiles);
      }
      continue;
    }

    if (!entry.isFile() || isMemoryHistoryExcluded(insideMemory)) {
      continue;
    }

    const tracked = await trackMemoryFile(rootDir, absolutePath, previousFiles);
    if (tracked) {
      results.push(tracked);
    }
  }
}

export async function scanMemoryFiles(
  memoryDir: string,
  previousFiles: Record<string, PersistedMemoryFileRecord> = {}
): Promise<MemoryTrackedFile[]> {
  const results: MemoryTrackedFile[] = [];
  if (!(await pathExists(memoryDir))) {
    return results;
  }

  await scanMemoryFilesRecursive(memoryDir, memoryDir, results, previousFiles);
  results.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  return results;
}

export function diffTrackedFiles(
  previousFiles: Record<string, PersistedMemoryFileRecord> | null | undefined,
  currentFiles: MemoryTrackedFile[]
): { added: MemoryTrackedFile[]; removed: string[]; modified: MemoryTrackedFile[] } {
  const previous = previousFiles ?? {};
  const currentByPath = new Map(currentFiles.map((file) => [file.relativePath, file]));
  const added: MemoryTrackedFile[] = [];
  const modified: MemoryTrackedFile[] = [];

  for (const file of currentFiles) {
    const previousEntry = previous[file.relativePath];
    if (!previousEntry) {
      added.push(file);
      continue;
    }

    // The hash is of the content, so a file that was only touched or moved between storage and
    // history is not embedded again.
    if (previousEntry.sha256 !== file.sha256) {
      modified.push(file);
    }
  }

  const removed = Object.keys(previous).filter((relativePath) => !currentByPath.has(relativePath));
  return { added, removed, modified };
}

function lineStartOffsets(text: string): number[] {
  const offsets = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") {
      offsets.push(index + 1);
    }
  }
  return offsets;
}

function resolveLineNumber(offsets: number[], charIndex: number): number {
  let low = 0;
  let high = offsets.length - 1;

  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (offsets[mid] <= charIndex) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return Math.max(1, high + 1);
}

export type MemoryTextReader = (file: MemoryTrackedFile) => Promise<string>;

const readFromStorage: MemoryTextReader = (file) => fsPromises.readFile(file.absolutePath, "utf8");

async function buildFileChunks(file: MemoryTrackedFile, readText: MemoryTextReader): Promise<MemoryChunk[]> {
  const text = await readText(file);
  if (!text.trim()) {
    return [];
  }

  const chunked = chunkMemoryFile(file.relativePath, text);
  const offsets = lineStartOffsets(chunked.normalizedText);
  return chunked.chunks.map((chunk) => ({
    id: createHash("sha256").update(`${file.relativePath}:${chunk.start}:${chunk.end}:${chunk.text}`).digest("hex").slice(0, 32),
    text: chunk.text,
    context: buildChunkContext({
      relativePath: file.relativePath,
      headingPath: chunk.headingPath,
      description: chunked.description
    }),
    filePath: file.absolutePath,
    relativePath: file.relativePath,
    lineStart: resolveLineNumber(offsets, chunk.start),
    lineEnd: resolveLineNumber(offsets, Math.max(chunk.start, chunk.end - 1))
  }));
}

export function applyEmbeddingTemplate(
  template: string | null,
  text: string,
  context: {
    relativePath?: string;
    filePath?: string;
    lineStart?: number;
    lineEnd?: number;
  } = {}
): string {
  if (!template || template.trim().length === 0) {
    return text;
  }

  const replacements: Record<string, string> = {
    text,
    relative_path: context.relativePath ?? "",
    relativePath: context.relativePath ?? "",
    file_path: context.filePath ?? "",
    filePath: context.filePath ?? "",
    line_start: context.lineStart != null ? String(context.lineStart) : "",
    lineStart: context.lineStart != null ? String(context.lineStart) : "",
    line_end: context.lineEnd != null ? String(context.lineEnd) : "",
    lineEnd: context.lineEnd != null ? String(context.lineEnd) : ""
  };

  let rendered = template;
  let replaced = false;
  for (const [key, value] of Object.entries(replacements)) {
    const next = rendered.replaceAll(`{{${key}}}`, value).replaceAll(`{${key}}`, value);
    if (next !== rendered) {
      replaced = true;
      rendered = next;
    }
  }

  return replaced ? rendered : `${template}${text}`;
}

export async function embedTexts(
  texts: string[],
  embeddingConfig: ResolvedMemoryEmbeddingConfig
): Promise<number[][]> {
  if (texts.length === 0) {
    return [];
  }

  const client = getOpenAiClient(embeddingConfig.provider);
  const vectors: number[][] = [];

  for (let index = 0; index < texts.length; index += MEMORY_EMBED_BATCH_SIZE) {
    const batch = texts.slice(index, index + MEMORY_EMBED_BATCH_SIZE);
    const response = await client.embeddings.create({
      model: embeddingConfig.model,
      input: batch
    });

    const sorted = [...response.data].sort((left, right) => left.index - right.index);
    for (const item of sorted) {
      vectors.push(Array.from(item.embedding));
    }
  }

  return vectors;
}

export async function buildIndexRows(
  files: MemoryTrackedFile[],
  embeddingConfig: ResolvedMemoryEmbeddingConfig,
  readText: MemoryTextReader = readFromStorage
): Promise<MemoryIndexRow[]> {
  const chunks = (await Promise.all(files.map((file) => buildFileChunks(file, readText)))).flat();
  if (chunks.length === 0) {
    return [];
  }

  const embeddingInputs = chunks.map((chunk) => applyEmbeddingTemplate(embeddingConfig.buildPromptTemplate, `${chunk.context}\n\n${chunk.text}`, {
    relativePath: chunk.relativePath,
    filePath: chunk.filePath,
    lineStart: chunk.lineStart,
    lineEnd: chunk.lineEnd
  }));
  const vectors = await embedTexts(embeddingInputs, embeddingConfig);

  return chunks.map((chunk, index) => ({
    id: chunk.id,
    text: chunk.text,
    search_text: `${chunk.context}\n\n${chunk.text}`,
    file_path: chunk.filePath,
    relative_path: chunk.relativePath,
    line_start: chunk.lineStart,
    line_end: chunk.lineEnd,
    vector: vectors[index] ?? []
  }));
}
