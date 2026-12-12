import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runGit } from "./git.js";

let gitDir: string;

beforeEach(async () => {
  gitDir = await fs.mkdtemp(path.join(os.tmpdir(), "memory-history-git-"));
});

afterEach(async () => {
  await fs.rm(gitDir, { recursive: true, force: true });
});

describe("runGit", () => {
  // A git that exits without reading its input used to crash the whole process with EPIPE.
  it("reports the result when git exits before reading its input", async () => {
    const result = await runGit({ gitDir, workTree: null }, ["--version"], { input: "x".repeat(8 * 1024 * 1024) });
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/^git version/);
  });
});
