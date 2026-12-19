import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { historyTree, listHistoryFiles, readHistoryBlobs } from "./files.js";
import { runGit } from "./git.js";
import type { MemoryHistoryTarget } from "./location.js";
import { isMemoryHistoryExcluded } from "./paths.js";
import { ensureHistoryRepo } from "./repo.js";
import { saveMemoryHistory, type SaveHistoryResult } from "./save.js";

const ATLAS = "11111111-1111-4111-8111-111111111111";

let root: string;
let target: MemoryHistoryTarget;
let records: Array<Record<string, unknown>>;

const db: MemoryRecordsQuery = async (sql) => {
  if (sql.includes("FROM memory_records")) return { rows: records };
  if (sql.includes("FROM environments")) return { rows: [{ id: ATLAS }] };
  return { rows: [] };
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "memory-history-files-"));
  const dir = path.join(root, "history", "w");
  target = {
    workspaceId: "w", workspaceRoot: root, dir, remoteDir: null, remoteUrl: null,
    repo: { gitDir: path.join(dir, "repo.git"), workTree: path.join(root, ".memory") }
  };
  records = [];
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

async function write(relative: string, content: string | Buffer): Promise<void> {
  const file = path.join(root, ".memory", relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

const save = (): Promise<SaveHistoryResult> => saveMemoryHistory({ db, target, meta: { source: "task", title: "step" } });

describe("the Memory files of the latest step", () => {
  it("lists the files history keeps, with contents readable from the working copy alone", async () => {
    const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02, 0xff]);
    await write("MEMORY.md", "overview\n");
    await write(`projects/${ATLAS}/notes.md`, "atlas notes\n");
    await write("diagram.png", image);
    records = [{ scope: "workspace", project_id: null, key: "branch", value: "main", pinned: true, source: "user", link: null }];
    await save();
    // The folder is not needed to read a step back.
    await fs.rm(path.join(root, ".memory"), { recursive: true, force: true });

    const { files } = await listHistoryFiles(target.repo);
    expect(files.map((file) => file.path).sort()).toEqual(["MEMORY.md", "diagram.png", `projects/${ATLAS}/notes.md`]);
    const contents = await readHistoryBlobs(target.repo, [...files.map((file) => file.blob), "0".repeat(40)]);
    const byPath = new Map(files.map((file) => [file.path, contents.get(file.blob)]));
    expect(byPath.get("MEMORY.md")?.toString("utf8")).toBe("overview\n");
    expect(byPath.get(`projects/${ATLAS}/notes.md`)?.toString("utf8")).toBe("atlas notes\n");
    expect(byPath.get("diagram.png")?.equals(image)).toBe(true);
    expect(files.find((file) => file.path === "diagram.png")?.sizeBytes).toBe(image.length);
    expect(contents.size).toBe(3);
  });

  it("gives the same tree while nothing changed, and a new one after an edit", async () => {
    await expect(historyTree(target.repo)).rejects.toThrow("missing");
    await expect(listHistoryFiles(target.repo)).rejects.toThrow("missing");
    await ensureHistoryRepo(target.repo);
    expect((await listHistoryFiles(target.repo)).files).toEqual([]);
    await write("MEMORY.md", "overview\n");
    await save();
    const before = await listHistoryFiles(target.repo);
    expect((await save()).status).toBe("unchanged");
    expect((await listHistoryFiles(target.repo)).tree).toBe(before.tree);
    await write("MEMORY.md", "overview, edited\n");
    await save();
    const after = await listHistoryFiles(target.repo);
    expect(after.tree).not.toBe(before.tree);
    expect(after.files[0]?.blob).not.toBe(before.files[0]?.blob);
  });

  it("leaves out exactly the paths the exclusion rule names", async () => {
    const paths = [
      "MEMORY.md", "index/summary.md", "notes/index/summary.md", `projects/${ATLAS}/index/summary.md`,
      `projects/${ATLAS}/deep/index/summary.md`, ".thinking", `projects/${ATLAS}/.thinking`,
      ".thinking_worker1", ".meowbert/state.md", "topic/.meowbert/state.md"
    ];
    for (const file of paths) await write(file, `${file}\n`);
    await save();

    const kept = new Set((await listHistoryFiles(target.repo)).files.map((file) => file.path));
    const inGit = new Set((await runGit(target.repo, ["ls-tree", "-r", "--name-only", "refs/heads/main"])).stdout.split("\n").filter(Boolean));
    for (const file of paths) {
      expect([file, inGit.has(file)]).toEqual([file, !isMemoryHistoryExcluded(file)]);
      expect([file, kept.has(file)]).toEqual([file, !isMemoryHistoryExcluded(file)]);
    }
  });

  it("reports files too large for history on every save, and forgets a retired record", async () => {
    await write("MEMORY.md", "overview\n");
    await write("huge.md", "x".repeat(1024 * 1024 + 1));
    records = [{ scope: "workspace", project_id: null, key: "branch", value: "main", pinned: true, source: "user", link: null }];
    expect(await save()).toMatchObject({ status: "saved", oversized: ["huge.md"] });
    expect(await save()).toEqual({ status: "unchanged", oversized: ["huge.md"] });
    expect((await listHistoryFiles(target.repo)).files.map((file) => file.path)).toEqual(["MEMORY.md"]);

    records = [];
    expect((await save()).status).toBe("saved");
    const tracked = (await runGit(target.repo, ["ls-tree", "-r", "--name-only", "refs/heads/main"])).stdout.split("\n").filter(Boolean);
    expect(tracked).toEqual(["MEMORY.md"]);
  });

  it("ignores untracked temp files that disappear while staging changes", async () => {
    await write("MEMORY.md", "overview\n");
    await write("vanish-before-stat.tmp", "temp\n");
    await write("vanish-before-add.tmp", "temp\n");
    const realLstat = fs.lstat.bind(fs);
    let removedAfterStat = false;
    const spy = vi.spyOn(fs, "lstat").mockImplementation(async (targetPath, ...rest) => {
      const asString = String(targetPath);
      if (asString.endsWith("vanish-before-stat.tmp")) {
        await fs.rm(asString, { force: true });
        return realLstat(targetPath, ...rest);
      }
      if (asString.endsWith("vanish-before-add.tmp") && !removedAfterStat) {
        removedAfterStat = true;
        const stats = await realLstat(targetPath, ...rest);
        await fs.rm(asString, { force: true });
        return stats;
      }
      return realLstat(targetPath, ...rest);
    });
    try {
      expect((await save()).status).toBe("saved");
      expect((await listHistoryFiles(target.repo)).files.map((file) => file.path)).toEqual(["MEMORY.md"]);
    } finally {
      spy.mockRestore();
    }
  });
});
