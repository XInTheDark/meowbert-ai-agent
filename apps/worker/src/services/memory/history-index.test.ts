import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/config.js", () => ({
  config: {
    db: { url: "postgres://postgres:postgres@127.0.0.1:5432/meowbert-test" },
    memory: { indexCacheRoot: "/tmp/meowbert-memory-history-index-tests" },
    runtime: { tasksRoot: "/tmp/meowbert-runtime-tasks", workerConcurrency: 4 }
  }
}));

vi.mock("../../lib/db.js", () => ({
  query: vi.fn(async () => ({ rows: [{ api_key: "test-key", base_url: "https://api.openai.com/v1" }] }))
}));

// Every text sent for embedding, so a test can tell what a sync had to embed.
const embedded = vi.hoisted(() => ({ texts: [] as string[] }));

vi.mock("@meowbert/run-executor/agent/openai-client", () => ({
  getOpenAiClient: () => ({
    embeddings: {
      create: async ({ input }: { input: string | string[] }) => {
        const items = Array.isArray(input) ? input : [input];
        embedded.texts.push(...items);
        return {
          data: items.map((text, index) => ({
            index,
            embedding: [text.toLowerCase().includes("pnpm") ? 10 : 0, text.toLowerCase().includes("yarn") ? 10 : 0, 1]
          }))
        };
      }
    }
  })
}));

import { saveMemoryHistory, type MemoryHistoryTarget } from "@meowbert/shared/memory-history";
import {
  searchMemoryIndex,
  stopWorkspaceMemoryWatchers,
  syncWorkspaceMemoryFromHistory,
  syncWorkspaceMemoryNow,
  type SavedMemoryHistory
} from "./index.js";
import { awaitMemorySyncWithin } from "./watcher.js";
import { getWorkspaceMemoryPaths } from "./shared.js";

let workspaceRoot: string;
let target: MemoryHistoryTarget;

beforeEach(() => {
  workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-history-index-"));
  const dir = path.join(workspaceRoot, "history");
  target = {
    workspaceId: "workspace-1", workspaceRoot, dir, remoteDir: null, remoteUrl: null,
    repo: { gitDir: path.join(dir, "repo.git"), workTree: path.join(workspaceRoot, ".memory") }
  };
  embedded.texts = [];
});

afterEach(async () => {
  await stopWorkspaceMemoryWatchers();
  fs.rmSync(getWorkspaceMemoryPaths(workspaceRoot).indexDir, { recursive: true, force: true });
  fs.rmSync(workspaceRoot, { recursive: true, force: true });
});

function write(relative: string, content: string | Buffer): void {
  const file = path.join(workspaceRoot, ".memory", relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// Saves a history step the way a run does, and gives back what the index reads from it.
async function saveStep(): Promise<SavedMemoryHistory> {
  const result = await saveMemoryHistory({ db: async () => ({ rows: [] }), target, meta: { source: "task", title: "step" } });
  if (result.status === "deferred") throw new Error("history was not saved");
  return { repo: target.repo, oversized: result.oversized };
}

const search = (query: string) => searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query, limit: 5 });
const embeddedDocuments = () => embedded.texts.filter((text) => text.includes("\n"));
const readManifest = () => JSON.parse(fs.readFileSync(getWorkspaceMemoryPaths(workspaceRoot).manifestPath, "utf8"));

describe("indexing Memory from its history", () => {
  it("builds the index from the saved step without reading the Memory folder", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    write("projects/p1/notes.md", "The project uses yarn workspaces.\n");
    const saved = await saveStep();
    // Whatever the index needs must come from history: the folder is gone.
    fs.rmSync(path.join(workspaceRoot, ".memory"), { recursive: true, force: true });

    await syncWorkspaceMemoryFromHistory(workspaceRoot, saved);

    const result = await search("pnpm");
    expect(result.sync_status.state).toBe("ready");
    expect(result.items[0]?.relative_path).toBe(".memory/preferences.md");
    expect(result.items[0]?.file_path).toBe(path.join(workspaceRoot, ".memory", "preferences.md"));
    expect((await search("yarn")).items[0]?.relative_path).toBe(".memory/projects/p1/notes.md");
  });

  it("embeds only the files a new step changed, and nothing when the step is the same", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    write("tooling.md", "Linting runs before every commit.\n");
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(embeddedDocuments()).toHaveLength(2);
    const manifestBefore = fs.readFileSync(getWorkspaceMemoryPaths(workspaceRoot).manifestPath, "utf8");

    embedded.texts = [];
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(embedded.texts).toEqual([]);
    expect(fs.readFileSync(getWorkspaceMemoryPaths(workspaceRoot).manifestPath, "utf8")).toBe(manifestBefore);

    write("tooling.md", "Switch the monorepo to yarn.\n");
    fs.rmSync(path.join(workspaceRoot, ".memory", "preferences.md"));
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(embeddedDocuments()).toHaveLength(1);
    expect(embeddedDocuments()[0]).toContain("yarn");
    expect((await search("yarn")).items[0]?.relative_path).toBe(".memory/tooling.md");
    expect((await search("pnpm")).items.map((item) => item.relative_path)).not.toContain(".memory/preferences.md");
  });

  it("keeps an index built by scanning the folder, instead of embedding it all again", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    // A scan also creates the default MEMORY.md, so two files are embedded.
    await syncWorkspaceMemoryNow(workspaceRoot);
    expect(embeddedDocuments()).toHaveLength(2);

    embedded.texts = [];
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(embedded.texts).toEqual([]);
    expect(readManifest().files[".memory/preferences.md"].blob).toMatch(/^[0-9a-f]{40}$/);
    expect((await search("pnpm")).items[0]?.relative_path).toBe(".memory/preferences.md");

    // And back: a later scan finds the same content and embeds nothing either.
    embedded.texts = [];
    await syncWorkspaceMemoryNow(workspaceRoot);
    expect(embeddedDocuments()).toEqual([]);
  });

  it("skips binary files without reading them again, and leaves out what history leaves out", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    write("diagram.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
    write(".thinking", "pnpm checkpoint log\n");
    write("projects/p1/index/files.md", "pnpm generated file index\n");
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());

    expect(Object.keys(readManifest().files)).toEqual([".memory/preferences.md"]);
    expect(readManifest().ignored_blobs).toHaveLength(1);
    expect((await search("pnpm")).items.map((item) => item.relative_path)).toEqual([".memory/preferences.md"]);

    // The same rule holds for a workspace indexed by scanning.
    const scanned = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-scanned-"));
    try {
      fs.mkdirSync(path.join(scanned, ".memory", "index"), { recursive: true });
      fs.writeFileSync(path.join(scanned, ".memory", "preferences.md"), "Use pnpm for package management.\n");
      fs.writeFileSync(path.join(scanned, ".memory", ".thinking"), "pnpm checkpoint log\n");
      fs.writeFileSync(path.join(scanned, ".memory", "index", "files.md"), "pnpm generated file index\n");
      await syncWorkspaceMemoryNow(scanned);
      expect(Object.keys(JSON.parse(fs.readFileSync(getWorkspaceMemoryPaths(scanned).manifestPath, "utf8")).files))
        .toEqual([".memory/MEMORY.md", ".memory/preferences.md"]);
    } finally {
      await stopWorkspaceMemoryWatchers();
      fs.rmSync(getWorkspaceMemoryPaths(scanned).indexDir, { recursive: true, force: true });
      fs.rmSync(scanned, { recursive: true, force: true });
    }
  });

  it("indexes a file too large for history from storage, and drops it once it is deleted", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    write("archive.md", `yarn migration notes\n${"filler line of an old log\n".repeat(45_000)}`);
    const saved = await saveStep();
    expect(saved.oversized).toEqual(["archive.md"]);
    await syncWorkspaceMemoryFromHistory(workspaceRoot, saved);
    expect(Object.keys(readManifest().files)).toEqual([".memory/archive.md", ".memory/preferences.md"]);
    expect((await search("yarn")).items[0]?.relative_path).toBe(".memory/archive.md");

    fs.rmSync(path.join(workspaceRoot, ".memory", "archive.md"));
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(Object.keys(readManifest().files)).toEqual([".memory/preferences.md"]);
  }, 60_000);

  it("drops an earlier tracked text file once overwritten with an oversized binary file", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    write("notes.md", "The project uses yarn workspaces.\n");
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect((await search("yarn")).items.map((item) => item.relative_path)).toContain(".memory/notes.md");

    const binary = Buffer.alloc(1024 * 1024 + 64, 0);
    write("notes.md", binary);
    const saved = await saveStep();
    expect(saved.oversized).toEqual(["notes.md"]);
    await syncWorkspaceMemoryFromHistory(workspaceRoot, saved);

    expect(Object.keys(readManifest().files)).toEqual([".memory/preferences.md"]);
    expect((await search("yarn")).items.map((item) => item.relative_path)).not.toContain(".memory/notes.md");
  });

  it("preserves the searchable index if the history working copy disappears before sync", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    const saved = await saveStep();
    await syncWorkspaceMemoryFromHistory(workspaceRoot, saved);

    fs.rmSync(target.repo.gitDir, { recursive: true, force: true });
    await syncWorkspaceMemoryFromHistory(workspaceRoot, saved);

    const result = await search("pnpm");
    expect(result.sync_status.state).toBe("error");
    expect(result.items[0]?.relative_path).toBe(".memory/preferences.md");
  });

  it("keeps manifest metadata for binary-only Memory so searches do not re-trigger syncs", async () => {
    write("diagram.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3]));
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());

    const manifest = readManifest();
    expect(manifest.files).toEqual({});
    expect(manifest.source_tree).toMatch(/^[0-9a-f]{40}$/);
    expect(manifest.ignored_blobs).toHaveLength(1);

    const before = fs.readFileSync(getWorkspaceMemoryPaths(workspaceRoot).manifestPath, "utf8");
    await syncWorkspaceMemoryFromHistory(workspaceRoot, await saveStep());
    expect(fs.readFileSync(getWorkspaceMemoryPaths(workspaceRoot).manifestPath, "utf8")).toBe(before);

    const result = await search("pnpm");
    expect(result.sync_status.state).toBe("ready");
    expect(result.sync_status.search_target).toBe("none");
    expect(result.items).toEqual([]);
  });

  it("shares an in-flight history sync instead of starting a second refresh", async () => {
    write("preferences.md", "Use pnpm for package management.\n");
    const saved = await saveStep();
    const inFlight = syncWorkspaceMemoryFromHistory(workspaceRoot, saved);
    const redundant = vi.fn(async () => undefined);

    await awaitMemorySyncWithin(workspaceRoot, redundant, 5_000);
    await inFlight;

    expect(redundant).not.toHaveBeenCalled();
    expect((await search("pnpm")).items[0]?.relative_path).toBe(".memory/preferences.md");
  });
});
