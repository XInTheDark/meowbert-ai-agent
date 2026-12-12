import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WORKSPACE = "11111111-1111-4111-8111-111111111111";
const state = { dataDir: "", remoteDir: "", pending: false, remoteUrl: "/storage/history" as string | null };

vi.mock("./context.js", () => ({
  memoryHistoryContext: () => ({ db: async () => ({ rows: state.pending ? [{}] : [] }), storage: {}, dataDir: state.dataDir })
}));
vi.mock("@meowbert/shared/memory-history", async (original) => ({
  ...await original<typeof import("@meowbert/shared/memory-history")>(),
  resolveMemoryHistoryTarget: async (_context: unknown, workspaceId: string) => {
    const dir = path.join(state.dataDir, workspaceId);
    return { unavailable: null, target: { workspaceId, dir, repo: { gitDir: path.join(dir, "repo.git"), workTree: null }, remoteDir: state.remoteDir, remoteUrl: state.remoteUrl } };
  }
}));

const { dropIdleWorkingCopies } = await import("./working-copy-sweep.js");
const DAY_MS = 86_400_000;
const gitDir = () => path.join(state.dataDir, WORKSPACE, "repo.git");
const hasWorkingCopy = () => fs.stat(gitDir()).then(() => true, () => false);

describe("idle working copies", () => {
  beforeEach(async () => {
    const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "history-sweep-")));
    Object.assign(state, { dataDir: path.join(root, "data"), remoteDir: path.join(root, "remote"), pending: false, remoteUrl: "/storage/history" });
    await fs.mkdir(gitDir(), { recursive: true });
    await fs.mkdir(state.remoteDir, { recursive: true });
    await fs.writeFile(path.join(state.remoteDir, "config.toml"), "");
    await fs.writeFile(path.join(state.dataDir, WORKSPACE, "last-used"), "");
  });
  afterEach(() => fs.rm(path.dirname(state.dataDir), { recursive: true, force: true }));

  it("drops a copy unused for a week once its history is on storage", async () => {
    expect(await dropIdleWorkingCopies(Date.now() + 6 * DAY_MS)).toBe(0);
    expect(await dropIdleWorkingCopies(Date.now() + 8 * DAY_MS)).toBe(1);
    expect(await hasWorkingCopy()).toBe(false);
  });

  it("keeps a copy that is the only one or has steps left to push", async () => {
    const later = Date.now() + 8 * DAY_MS;
    state.pending = true;
    expect(await dropIdleWorkingCopies(later)).toBe(0);
    Object.assign(state, { pending: false, remoteUrl: null });
    expect(await dropIdleWorkingCopies(later)).toBe(0);
    state.remoteUrl = "/storage/history";
    await fs.rm(path.join(state.remoteDir, "config.toml"));
    expect(await dropIdleWorkingCopies(later)).toBe(0);
    expect(await hasWorkingCopy()).toBe(true);
  });
});
