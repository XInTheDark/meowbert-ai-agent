import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listMemoryFiles } from "./list.js";
import { readMemoryFile, writeMemoryFile } from "./read-write.js";

const PROJECT = "11111111-1111-4111-8111-111111111111";
let root: string;

async function write(relative: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(path.join(root, ".memory", relative)), { recursive: true });
  await fs.writeFile(path.join(root, ".memory", relative), content);
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "memory-files-"));
  await write("MEMORY.md", "workspace\n");
  await write("topics/deploy.md", "deploy\n");
  await write("index/generated.md", "generated\n");
  await write(`projects/${PROJECT}/MEMORY.md`, "project\n");
  await write(`projects/${PROJECT}/.thinking`, "scratch\n");
  await write(`projects/${PROJECT}/api.md`, "api\n");
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe("Memory files", () => {
  it("lists what each scope owns, MEMORY.md first, without generated or hidden files", async () => {
    expect((await listMemoryFiles(root, null)).map((file) => file.path)).toEqual(["MEMORY.md", "topics/deploy.md"]);
    expect((await listMemoryFiles(root, PROJECT)).map((file) => file.path)).toEqual(["MEMORY.md", "api.md"]);
    expect(await listMemoryFiles(root, "22222222-2222-4222-8222-222222222222")).toEqual([]);
  });

  it("refuses paths outside the scope", async () => {
    await fs.symlink(path.join(root, ".memory"), path.join(root, ".memory", "projects", PROJECT, "link"));
    for (const unsafe of ["../MEMORY.md", "/etc/hosts", ".thinking", "link/MEMORY.md"]) {
      await expect(readMemoryFile({ workspaceRoot: root, projectId: PROJECT, path: unsafe })).rejects.toMatchObject({ statusCode: 404 });
    }
    await expect(readMemoryFile({ workspaceRoot: root, projectId: null, path: `projects/${PROJECT}/api.md` })).rejects.toMatchObject({ statusCode: 404 });
  });

  it("saves an edit only over the version that was read", async () => {
    const location = { workspaceRoot: root, projectId: PROJECT, path: "api.md" };
    const opened = await readMemoryFile(location);
    const saved = await writeMemoryFile(location, "api v2\n", opened.hash);
    expect(saved.content).toBe("api v2\n");
    await expect(writeMemoryFile(location, "stale edit\n", opened.hash)).rejects.toMatchObject({ statusCode: 409 });
    expect(await fs.readFile(path.join(root, ".memory", "projects", PROJECT, "api.md"), "utf8")).toBe("api v2\n");
  });
});
