import { createHash } from "node:crypto";
import path from "node:path";
import { WORKSPACE_MEMORY_DIRNAME } from "@meowbert/shared";
import {
  historyTree,
  isMemoryHistoryExcluded,
  listHistoryFiles,
  readHistoryBlobs,
  type HistoryFile,
  type HistoryRepo
} from "@meowbert/shared/memory-history";
import { isLikelyBinaryBuffer, trackMemoryFile } from "./indexing.js";
import {
  MEMORY_BINARY_SAMPLE_BYTES,
  type MemoryIndexSource,
  type MemoryManifest,
  type MemoryTrackedFile
} from "./shared.js";

// Memory history already goes over the Memory folder each time it saves a step, and keeps the
// result in a repository on the server's own disk. Reading the latest step from there tells which
// files changed, and gives their text, without going over the folder on storage a second time.

// What a history save leaves for the index to read.
export interface SavedMemoryHistory {
  repo: HistoryRepo;
  // Files history leaves out for their size, as paths inside the Memory folder. They are the only
  // ones still read from storage.
  oversized: string[];
}

// Contents are read from git a batch at a time, so a large Memory is never held in one buffer.
const BLOB_BATCH_BYTES = 16 * 1024 * 1024;

interface ReadFiles {
  tracked: MemoryTrackedFile[];
  texts: Map<string, string>;
  binaryBlobs: string[];
}

function toTrackedFile(memoryDir: string, file: HistoryFile, sha256: string, hashedAtMs: number): MemoryTrackedFile {
  return {
    absolutePath: path.resolve(memoryDir, file.path),
    relativePath: `${WORKSPACE_MEMORY_DIRNAME}/${file.path}`,
    sha256,
    sizeBytes: file.sizeBytes,
    // History says nothing about the file's time on storage.
    modifiedAtMs: 0,
    hashedAtMs,
    blob: file.blob
  };
}

function batchBySize(files: HistoryFile[]): HistoryFile[][] {
  const batches: HistoryFile[][] = [];
  let batch: HistoryFile[] = [];
  let bytes = 0;
  for (const file of files) {
    if (batch.length > 0 && bytes + file.sizeBytes > BLOB_BATCH_BYTES) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(file);
    bytes += file.sizeBytes;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

// Reads the given files from history, hashing the text ones and setting the binary ones aside.
async function readFromHistory(repo: HistoryRepo, memoryDir: string, files: HistoryFile[]): Promise<ReadFiles> {
  const result: ReadFiles = { tracked: [], texts: new Map(), binaryBlobs: [] };
  for (const batch of batchBySize(files)) {
    const contents = await readHistoryBlobs(repo, [...new Set(batch.map((file) => file.blob))]);
    for (const file of batch) {
      const content = contents.get(file.blob);
      if (!content) continue;
      if (isLikelyBinaryBuffer(content.subarray(0, MEMORY_BINARY_SAMPLE_BYTES))) {
        result.binaryBlobs.push(file.blob);
        continue;
      }
      const tracked = toTrackedFile(memoryDir, file, createHash("sha256").update(content).digest("hex"), Date.now());
      result.tracked.push(tracked);
      result.texts.set(tracked.relativePath, content.toString("utf8"));
    }
  }
  return result;
}

// Whether the manifest already describes this exact tree, so no file needs a look. A manifest
// entry without a blob id came from storage (a scan, or a file too large for history), and the
// tree says nothing about those.
function describesTree(manifest: MemoryManifest | null, tree: string): boolean {
  return manifest?.source_tree === tree && Object.values(manifest.files).every((file) => typeof file.blob === "string");
}

// Files too large for history, read from storage one at a time. They replace whatever older,
// smaller version history still has at the same path.
async function trackOversized(memoryDir: string, oversized: string[], manifest: MemoryManifest | null): Promise<MemoryTrackedFile[]> {
  const tracked: MemoryTrackedFile[] = [];
  for (const file of oversized) {
    if (isMemoryHistoryExcluded(file)) continue;
    const found = await trackMemoryFile(memoryDir, path.resolve(memoryDir, file), manifest?.files ?? {}).catch(() => null);
    if (found) tracked.push(found);
  }
  return tracked;
}

export function historyIndexSource(input: SavedMemoryHistory & { memoryDir: string }): MemoryIndexSource {
  return async ({ manifest, indexCurrent }) => {
    const tree = await historyTree(input.repo);
    if (indexCurrent && input.oversized.length === 0 && describesTree(manifest, tree)) return null;

    const listing = await listHistoryFiles(input.repo, tree);
    // Oversized files on storage replace any older, smaller version history still holds at the same
    // path, even when the oversized file itself is binary or unreadable and not indexed.
    const oversizedPaths = new Set(input.oversized.map((file) => `${WORKSPACE_MEMORY_DIRNAME}/${file}`));

    // A rebuild embeds every file, so every file's text is needed; otherwise only what is new.
    const known = indexCurrent ? manifest?.files ?? {} : {};
    const knownBinary = new Set(manifest?.ignored_blobs ?? []);
    const unchanged: MemoryTrackedFile[] = [];
    const binaryBlobs: string[] = [];
    const toRead: HistoryFile[] = [];
    for (const file of listing.files) {
      const relativePath = `${WORKSPACE_MEMORY_DIRNAME}/${file.path}`;
      if (file.sizeBytes <= 0 || oversizedPaths.has(relativePath)) continue;
      const previous = known[relativePath];
      if (previous?.blob === file.blob) unchanged.push(toTrackedFile(input.memoryDir, file, previous.sha256, previous.hashedAtMs ?? Date.now()));
      else if (knownBinary.has(file.blob)) binaryBlobs.push(file.blob);
      else toRead.push(file);
    }

    const read = await readFromHistory(input.repo, input.memoryDir, toRead);
    const oversized = await trackOversized(input.memoryDir, input.oversized, manifest);
    const files = [...unchanged, ...read.tracked, ...oversized];
    files.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    return {
      files,
      sourceTree: listing.tree,
      ignoredBlobs: [...new Set([...binaryBlobs, ...read.binaryBlobs])].sort(),
      readText: (file) => readText(input.repo, read.texts, file)
    };
  };
}

async function readText(repo: HistoryRepo, texts: Map<string, string>, file: MemoryTrackedFile): Promise<string> {
  const text = texts.get(file.relativePath);
  if (text !== undefined) return text;
  if (!file.blob) return (await import("node:fs/promises")).readFile(file.absolutePath, "utf8");
  const content = (await readHistoryBlobs(repo, [file.blob])).get(file.blob);
  if (!content) throw new Error(`Memory history no longer has ${file.relativePath}.`);
  return content.toString("utf8");
}
