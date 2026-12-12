import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MemoryRecordsQuery } from "../memory-records-store.js";
import { resolveHistoryRemote, type MemoryHistoryTarget } from "./location.js";
import { isOnRcloneMount } from "./rclone-mount.js";
import { isLockedError, withHistoryLock } from "./lock.js";
import type { HistoryStepMeta } from "./message.js";
import { listHistorySteps } from "./log.js";
import { applyRestoredFiles } from "./restore-apply.js";
import { planRestore } from "./restore-plan.js";
import { saveMemoryHistory } from "./save.js";
import { readHistoryStep } from "./step-detail.js";
import { trimHistory } from "./trim.js";

const ATLAS = "11111111-1111-4111-8111-111111111111";
const BILLING = "22222222-2222-4222-8222-222222222222";

let root: string;
let target: MemoryHistoryTarget;
let records: Array<Record<string, unknown>>;
let projects: string[];

const db: MemoryRecordsQuery = async (sql) => {
  if (sql.includes("FROM memory_records")) return { rows: records };
  if (sql.includes("FROM environments")) return { rows: projects.map((id) => ({ id })) };
  return { rows: [] };
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "memory-history-"));
  const dir = path.join(root, "history", "w");
  target = {
    workspaceId: "w", workspaceRoot: root, dir, remoteDir: null, remoteUrl: null,
    repo: { gitDir: path.join(dir, "repo.git"), workTree: path.join(root, ".memory") }
  };
  records = [];
  projects = [ATLAS, BILLING];
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

async function write(relative: string, content: string): Promise<void> {
  const file = path.join(root, ".memory", relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

const read = (relative: string) => fs.readFile(path.join(root, ".memory", relative), "utf8");

async function save(title: string, meta: Partial<HistoryStepMeta> = {}): Promise<string | null> {
  const result = await saveMemoryHistory({ db, target, meta: { source: "task", title, ...meta } });
  return result.status === "saved" ? result.commit : null;
}

function record(key: string, value: string, projectId: string | null = ATLAS) {
  return { scope: projectId ? "project" : "workspace", project_id: projectId, key, value, pinned: true, source: "user", link: null };
}

describe("Memory history", () => {
  it("saves a step only when something that is kept has changed", async () => {
    await write("MEMORY.md", "overview\n");
    expect(await save("first")).toMatch(/^[0-9a-f]{40}$/);
    expect(await save("nothing")).toBeNull();
    await write("index/summary.md", "generated\n");
    await write(`projects/${ATLAS}/index/summary.md`, "generated\n");
    await write(`projects/${ATLAS}/.thinking`, "scratch\n");
    expect(await save("only generated files")).toBeNull();
    records = [record("release-branch", "release/2.x")];
    expect(await save("a record")).not.toBeNull();
  });

  it("lists each Project's own steps and what they changed", async () => {
    await write(`projects/${ATLAS}/MEMORY.md`, "atlas\n");
    records = [record("release-branch", "release/2.x")];
    await save("atlas start", { taskId: "t1", projectId: ATLAS });
    await write(`projects/${BILLING}/MEMORY.md`, "billing\n");
    await save("billing start", { projectId: BILLING });
    await write(`projects/${ATLAS}/deploy.md`, "deploy\n");
    records = [record("release-branch", "main"), record("beta", "18 December")];
    await save("tidy up", { taskId: "t2", projectId: ATLAS });

    const atlas = await listHistorySteps(target.repo, { projectId: ATLAS, limit: 10 });
    expect(atlas.map((step) => [step.title, step.files, step.records])).toEqual([["tidy up", 1, 2], ["atlas start", 1, 1]]);
    expect(atlas[0]).toMatchObject({ source: "task", taskId: "t2", parentId: expect.any(String) });
    expect((await listHistorySteps(target.repo, { projectId: null, limit: 10 })).map((step) => step.title))
      .toEqual(["tidy up", "billing start", "atlas start"]);
    expect((await listHistorySteps(target.repo, { projectId: ATLAS, limit: 10, before: atlas[0]!.id })).map((step) => step.title))
      .toEqual(["atlas start"]);
  });

  it("shows a step's line changes and record changes", async () => {
    await write(`projects/${ATLAS}/deploy.md`, "one\ntwo\n");
    records = [record("release-branch", "release/2.x")];
    await save("start");
    await write(`projects/${ATLAS}/deploy.md`, "one\nthree\n");
    records = [record("release-branch", "main")];
    const id = (await save("edit"))!;

    const detail = await readHistoryStep(target.repo, id, ATLAS);
    expect(detail?.files).toEqual([expect.objectContaining({ path: `projects/${ATLAS}/deploy.md`, status: "edited" })]);
    expect(detail?.files[0]?.lines.filter((line) => line.kind !== "context" && line.kind !== "hunk"))
      .toEqual([{ kind: "del", text: "two" }, { kind: "add", text: "three" }]);
    expect(detail?.records).toEqual([expect.objectContaining({
      key: "release-branch", before: expect.objectContaining({ value: "release/2.x" }), after: expect.objectContaining({ value: "main" })
    })]);
    expect(await readHistoryStep(target.repo, "0".repeat(40), ATLAS)).toBeNull();
  });

  it("restores a Project to before a change without touching the rest", async () => {
    await write("MEMORY.md", "shared\n");
    await write(`projects/${ATLAS}/deploy.md`, "careful steps\n");
    await write(`projects/${ATLAS}/conventions.md`, "two spaces\n");
    records = [record("release-branch", "release/2.x")];
    await save("good");
    await write(`projects/${ATLAS}/deploy.md`, "just run it\n");
    await fs.rm(path.join(root, ".memory", `projects/${ATLAS}/conventions.md`));
    await write(`projects/${ATLAS}/scratch.md`, "new\n");
    await write("MEMORY.md", "shared, edited\n");
    records = [record("release-branch", "main"), record("extra", "added later")];
    const bad = (await save("bad"))!;

    const parent = (await listHistorySteps(target.repo, { projectId: ATLAS, limit: 1 }))[0]!.parentId!;
    const plan = await planRestore({ db, repo: target.repo, workspaceId: "w", target: parent, projectId: ATLAS });
    expect(plan.files.map((file) => [file.path.split("/")[2], file.action]).sort()).toEqual([
      ["conventions.md", "add_back"], ["deploy.md", "revert"], ["scratch.md", "remove"]
    ]);
    expect(plan.records.map((change) => [change.key, change.after?.value ?? null])).toEqual([["extra", null], ["release-branch", "release/2.x"]]);

    await applyRestoredFiles(target.repo, parent, plan.files);
    expect(await read(`projects/${ATLAS}/deploy.md`)).toBe("careful steps\n");
    expect(await read(`projects/${ATLAS}/conventions.md`)).toBe("two spaces\n");
    await expect(read(`projects/${ATLAS}/scratch.md`)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await read("MEMORY.md")).toBe("shared, edited\n");
    expect(bad).toBeTruthy();
  });

  it("leaves Projects created after the chosen point when restoring the workspace", async () => {
    await write("MEMORY.md", "shared\n");
    await write(`projects/${ATLAS}/MEMORY.md`, "atlas\n");
    const before = (await save("start"))!;
    await write("MEMORY.md", "shared, changed\n");
    await write(`projects/${BILLING}/MEMORY.md`, "billing\n");
    records = [record("invoice", "monthly", BILLING)];
    await save("billing joins");

    const plan = await planRestore({ db, repo: target.repo, workspaceId: "w", target: before, projectId: null });
    expect(plan.files).toEqual([{ path: "MEMORY.md", action: "revert" }]);
    expect(plan.records).toEqual([]);
  });

  it("keeps large files out of history and never restores over them", async () => {
    await write("notes.md", "first\n");
    const before = (await save("first"))!;
    await write("notes.md", "second\n");
    await save("second");
    const large = "x".repeat(1024 * 1024 + 1);
    await write("notes.md", large);
    await write("other.md", "other\n");
    await save("large");

    const plan = await planRestore({ db, repo: target.repo, workspaceId: "w", target: before, projectId: null });
    expect(plan.skipped).toEqual(["notes.md"]);
    expect(plan.files).toEqual([{ path: "other.md", action: "remove" }]);
    await applyRestoredFiles(target.repo, before, plan.files);
    expect(await read("notes.md")).toBe(large);
  });

  it("drops old steps while the newest stay restorable", async () => {
    for (let step = 1; step <= 25; step += 1) {
      await write("MEMORY.md", `version ${step}\n`);
      await save(`step ${step}`);
    }
    expect(await trimHistory(target.repo, { maxSteps: 3 })).toBe(true);
    const steps = await listHistorySteps(target.repo, { projectId: null, limit: 10 });
    expect(steps.map((step) => step.title)).toEqual(["step 25", "step 24", "step 23"]);
    expect(steps[2]!.parentId).toBeNull();
    await applyRestoredFiles(target.repo, steps[1]!.id, [{ path: "MEMORY.md", action: "revert" }]);
    expect(await read("MEMORY.md")).toBe("version 24\n");
  }, 60_000);

  it("holds the copy and repository locks independently", async () => {
    await withHistoryLock(target.dir, "push", async () => {
      expect(await withHistoryLock(target.dir, "repo", async () => "inner")).toBe("inner");
      await expect(withHistoryLock(target.dir, "push", async () => "second copy", false)).rejects.toSatisfy(isLockedError);
    });
  });

  it("lists nothing, rather than failing, before the repository exists", async () => {
    expect(await listHistorySteps(target.repo, { projectId: null, limit: 10 })).toEqual([]);
  });

  it("reaches history through the mount, its remote, or a disk, and never treats an rclone mount as a disk", async () => {
    const mounted = { id: "drive", type: "mounted" as const, mountPath: "/mnt/drive" };
    expect(resolveHistoryRemote(mounted, "/mnt/drive/workspaces/w/root")).toMatchObject({ remoteUrl: "/mnt/drive/workspaces/w/root/.meowbert/memory-history" });
    expect(resolveHistoryRemote({ ...mounted, rcloneRemote: "gdrive:meowbert-data" }, "/mnt/drive/workspaces/w/root"))
      .toMatchObject({ remoteUrl: "rclone://gdrive:meowbert-data/workspaces/w/root/.meowbert/memory-history" });
    const local = { id: "local", type: "local" as const, workspacesRoot: "/srv/workspaces", environmentsRoot: "/srv/environments" };
    expect(resolveHistoryRemote(local, "/srv/workspaces/w/root")).toMatchObject({ remoteUrl: "rclone://:local:/srv/workspaces/w/root/.meowbert/memory-history" });
    expect(resolveHistoryRemote(local, "/srv/workspaces/w/root", true)).toMatchObject({ remoteUrl: "/srv/workspaces/w/root/.meowbert/memory-history" });

    const mountInfo = path.join(root, "mountinfo");
    await fs.writeFile(mountInfo, "20 1 0:1 / / rw - ext4 /dev/sda rw\n36 20 0:44 / /srv rw - fuse.rclone gdrive:data rw\n");
    expect(await isOnRcloneMount("/srv/workspaces/w/root", mountInfo)).toBe(true);
    expect(await isOnRcloneMount("/var/data", mountInfo)).toBe(false);
  });
});
