import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { lastLines, readFileTail } from "./file-tail.js";

let dir: string | null = null;

async function writeLog(contents: string): Promise<string> {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "file-tail-"));
  const file = path.join(dir, "out.log");
  await fs.writeFile(file, contents);
  return file;
}

afterEach(async () => {
  if (dir) await fs.rm(dir, { recursive: true, force: true });
  dir = null;
});

describe("readFileTail", () => {
  it("returns the same tail as reading the whole file, across chunk boundaries", async () => {
    const lines = Array.from({ length: 50_000 }, (_, index) => `line ${index} ${"x".repeat(index % 97)}`);
    const file = await writeLog(`${lines.join("\n")}\n`);
    expect(lastLines(await readFileTail(file, 400), 400)).toBe(lines.slice(-400).join("\n"));
  });

  it("returns a short file whole and a missing file as empty", async () => {
    const file = await writeLog("one\ntwo");
    expect(await readFileTail(file, 10)).toBe("one\ntwo");
    expect(await readFileTail(path.join(dir!, "missing.log"), 10)).toBe("");
  });

  it("drops a partial multi-byte line at the read limit instead of returning broken text", async () => {
    const file = await writeLog(`${"é".repeat(100)}\nlast line\n`);
    expect(await readFileTail(file, 1, 20)).toBe("last line\n");
  });
});
