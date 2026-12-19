import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/config.js", () => ({
  config: {
    db: {
      url: "postgres://postgres:postgres@127.0.0.1:5432/meowbert-test"
    },
    memory: {
      indexCacheRoot: "/tmp/meowbert-memory-index-tests"
    },
    runtime: {
      tasksRoot: "/tmp/meowbert-runtime-tasks",
      workerConcurrency: 4
    }
  }
}));

vi.mock("../../lib/db.js", () => ({
  query: vi.fn(async () => ({ rows: [{ api_key: "test-key", base_url: "https://api.openai.com/v1" }] }))
}));

import { config } from "../../lib/config.js";
import { query } from "../../lib/db.js";
import {
  ensureProjectMemoryDir,
  ensureWorkspaceMemoryDir,
  readProjectMemoryMainFile,
  readWorkspaceMemoryMainFile,
  searchMemoryIndex,
  stopWorkspaceMemoryWatchers,
  syncWorkspaceMemoryNow
} from "./index.js";
import { getWorkspaceMemoryPaths } from "./shared.js";

function embedText(text: string): number[] {
  const lower = text.toLowerCase();
  return [
    lower.includes("pnpm") ? 10 : 0,
    lower.includes("yarn") ? 10 : 0,
    lower.includes("typescript") ? 5 : 0,
    Math.min(lower.length / 100, 5)
  ];
}

// Lets a test hold every embeddings request open, the way a slow provider does.
const embeddingGate = vi.hoisted(() => ({ wait: Promise.resolve() }));

vi.mock("@meowbert/run-executor/agent/openai-client", () => ({
  getOpenAiClient: (provider: { baseUrl: string }) => ({
    embeddings: {
      create: async ({ input }: { input: string | string[] }) => {
        await embeddingGate.wait;
        const items = Array.isArray(input) ? input : [input];
        return {
          data: items.map((text, index) => ({
            index,
            embedding: provider.baseUrl === "https://new-embeddings.test/v1" ? [...embedText(text), 1] : embedText(text)
          }))
        };
      }
    }
  })
}));

beforeEach(() => {
  vi.mocked(query).mockResolvedValue({ rows: [{ api_key: "test-key", base_url: "https://api.openai.com/v1" }] } as never);
});

afterEach(async () => {
  await stopWorkspaceMemoryWatchers();
});

describe("workspace memory indexing", () => {
  it("does not re-embed when the provider changes, and asks for a re-embed when vector sizes differ", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-provider-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "preferences.md"), "Use pnpm for package management.");
    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      const { manifestPath } = getWorkspaceMemoryPaths(workspaceRoot);
      const before = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      vi.mocked(query).mockResolvedValue({ rows: [{ api_key: "new-key", base_url: "https://new-embeddings.test/v1" }] } as never);

      await expect(searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query: "pnpm", limit: 5 })).rejects.toThrow("Re-embed Memory");
      expect(JSON.parse(fs.readFileSync(manifestPath, "utf8")).embedding_config_hash).toBe(before.embedding_config_hash);
    } finally {
      await stopWorkspaceMemoryWatchers();
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("re-embeds on the next search after an admin bumps the index generation", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-reembed-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "preferences.md"), "Use pnpm for package management.");
    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      const { manifestPath } = getWorkspaceMemoryPaths(workspaceRoot);
      const before = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      vi.mocked(query).mockResolvedValue({
        rows: [{ api_key: "new-key", base_url: "https://new-embeddings.test/v1", index_generation: 2 }]
      } as never);

      const result = await searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query: "pnpm", limit: 5 });
      expect(result.items[0]?.text).toContain("pnpm");
      expect(JSON.parse(fs.readFileSync(manifestPath, "utf8")).embedding_config_hash).not.toBe(before.embedding_config_hash);
    } finally {
      await stopWorkspaceMemoryWatchers();
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("stores derived memory index artifacts under the local cache root instead of the workspace root", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));

    try {
      const paths = getWorkspaceMemoryPaths(workspaceRoot);
      const memoryConfig = config.memory as { indexCacheRoot?: string } | undefined;
      const indexCacheRoot = memoryConfig?.indexCacheRoot ?? "";

      expect(paths.memoryDir).toBe(path.join(workspaceRoot, ".memory"));
      expect(paths.indexDir.startsWith(workspaceRoot)).toBe(false);
      expect(paths.dbDir.startsWith(workspaceRoot)).toBe(false);
      expect(paths.indexDir.startsWith(indexCacheRoot)).toBe(true);
      expect(paths.statusPath.startsWith(indexCacheRoot)).toBe(true);
      expect(paths.manifestPath.startsWith(indexCacheRoot)).toBe(true);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("creates a default MEMORY.md file", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));

    try {
      const memoryDir = await ensureWorkspaceMemoryDir(workspaceRoot);
      const mainFilePath = path.join(memoryDir, "MEMORY.md");
      expect(fs.existsSync(mainFilePath)).toBe(true);

      const mainFile = await readWorkspaceMemoryMainFile(workspaceRoot);
      expect(mainFile.path).toBe(mainFilePath);
      expect(mainFile.content).toContain("# MEMORY");
      expect(mainFile.content).toContain("Key commands and workflows");
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("creates a default project MEMORY.md file under workspace memory", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));
    const projectId = "11111111-1111-4111-8111-111111111111";

    try {
      const projectMemoryDir = await ensureProjectMemoryDir({
        workspaceRoot,
        projectId,
        projectName: "Research"
      });
      const mainFilePath = path.join(projectMemoryDir, "MEMORY.md");
      expect(mainFilePath).toBe(path.join(workspaceRoot, ".memory", "projects", projectId, "MEMORY.md"));
      expect(fs.existsSync(mainFilePath)).toBe(true);

      const mainFile = await readProjectMemoryMainFile({
        workspaceRoot,
        projectId,
        projectName: "Research"
      });
      expect(mainFile.path).toBe(mainFilePath);
      expect(mainFile.content).toContain("# PROJECT MEMORY");
      expect(mainFile.content).toContain("Research");
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("answers a search with the indexing status while a slow first index is still being built", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-slow-index-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "preferences.md"), "Use pnpm for package management.");
    let releaseEmbeddings = (): void => undefined;
    embeddingGate.wait = new Promise<void>((resolve) => {
      releaseEmbeddings = resolve;
    });

    try {
      const during = await searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query: "pnpm", limit: 5, syncWaitMs: 50 });
      expect(during.sync_status.state).toBe("indexing");
      expect(during.items).toEqual([]);

      // A second search shares the running build instead of waiting behind it.
      const again = await searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query: "pnpm", limit: 5, syncWaitMs: 50 });
      expect(again.sync_status.state).toBe("indexing");

      releaseEmbeddings();
      const after = await searchMemoryIndex({ workspaceId: "workspace-1", workspaceRoot, query: "pnpm", limit: 5 });
      expect(after.sync_status.state).toBe("ready");
      expect(after.items[0]?.text).toContain("pnpm");
    } finally {
      releaseEmbeddings();
      embeddingGate.wait = Promise.resolve();
      await stopWorkspaceMemoryWatchers();
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("indexes and searches workspace memory files", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "preferences.md"), "Use pnpm for package management.\nPrefer TypeScript.");

    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      const result = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "pnpm",
        limit: 5
      });

      expect(result.sync_status.state).toBe("ready");
      expect(result.items[0]?.relative_path).toBe(".memory/preferences.md");
      expect(result.items[0]?.text).toContain("pnpm");
      expect(result.items[0]?.line_start).toBe(1);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("restricts memory search to workspace or current project scope", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    const projectId = "11111111-1111-4111-8111-111111111111";
    const projectMemoryDir = path.join(memoryDir, "projects", projectId);
    fs.mkdirSync(projectMemoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "preferences.md"), "Use pnpm for workspace package management.");
    fs.writeFileSync(path.join(projectMemoryDir, "next-steps.md"), "Use pnpm to rebuild the project-specific dashboard.");

    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      const projectResult = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        currentProjectId: projectId,
        query: "pnpm",
        limit: 5,
        scope: "current_project"
      });
      expect(projectResult.items.map((item) => item.relative_path)).toEqual([
        `.memory/projects/${projectId}/next-steps.md`
      ]);

      const workspaceResult = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        currentProjectId: projectId,
        query: "pnpm",
        limit: 5,
        scope: "workspace"
      });
      expect(workspaceResult.items.some((item) => item.relative_path === ".memory/preferences.md")).toBe(true);
      expect(workspaceResult.items.some((item) => item.relative_path.startsWith(".memory/projects/"))).toBe(false);

      const pathResult = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "pnpm",
        limit: 5,
        scope: "all",
        paths: [`.memory/projects/${projectId}/`]
      });
      expect(pathResult.items.map((item) => item.relative_path)).toEqual([
        `.memory/projects/${projectId}/next-steps.md`
      ]);
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("updates search results after file edits and deletions", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    const notePath = path.join(memoryDir, "tooling.md");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(notePath, "Use pnpm in this repo.");

    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      let result = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "pnpm",
        limit: 5
      });
      expect(result.items[0]?.text).toContain("pnpm");

      fs.writeFileSync(notePath, "Use yarn in this repo.");
      await syncWorkspaceMemoryNow(workspaceRoot);
      result = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "yarn",
        limit: 5
      });
      expect(result.items[0]?.text).toContain("yarn");
      expect(result.items[0]?.relative_path).toBe(".memory/tooling.md");

      fs.rmSync(notePath, { force: true });
      await syncWorkspaceMemoryNow(workspaceRoot);
      result = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "yarn",
        limit: 5
      });
      expect(result.items.some((item) => item.relative_path === ".memory/tooling.md")).toBe(false);
      expect(result.sync_status.search_target).toBe("lancedb");
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("rebuilds the memory index when the Lance dataset disappears but the manifest remains", async () => {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), "meowbert-memory-workspace-"));
    const memoryDir = path.join(workspaceRoot, ".memory");
    fs.mkdirSync(memoryDir, { recursive: true });
    fs.writeFileSync(path.join(memoryDir, "recovery.md"), "Use pnpm for recovery checks.");

    try {
      await syncWorkspaceMemoryNow(workspaceRoot);
      const { dbDir } = getWorkspaceMemoryPaths(workspaceRoot);
      fs.rmSync(path.join(dbDir, "memory_chunks_v1.lance"), { recursive: true, force: true });

      await syncWorkspaceMemoryNow(workspaceRoot);
      const result = await searchMemoryIndex({
        workspaceId: "workspace-1",
        workspaceRoot,
        query: "recovery",
        limit: 5
      });
      const recoveryItem = result.items.find((item) => item.relative_path === ".memory/recovery.md");

      expect(result.sync_status.state).toBe("ready");
      expect(recoveryItem?.text).toContain("recovery");
    } finally {
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
