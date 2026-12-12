import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

// Runs the guard under the names grep, rg and find, with stand-in tools that only print
// "ran" and a mountinfo file that marks one folder as an rclone mount.
const guard = fileURLToPath(new URL("./remote-storage-guard.sh", import.meta.url));
let sandbox;
let remote;
let local;
let env;

before(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "remote-storage-guard-")));
  remote = path.join(sandbox, "remote mount");
  local = path.join(sandbox, "local");
  const bin = path.join(sandbox, "bin");
  const realBin = path.join(sandbox, "real");
  for (const dir of [path.join(remote, "docs"), local, bin, realBin]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(remote, "notes.txt"), "hello\n");
  fs.writeFileSync(path.join(local, "notes.txt"), "hello\n");
  for (const tool of ["grep", "rg", "find"]) {
    fs.writeFileSync(path.join(realBin, tool), "#!/bin/sh\necho ran\n", { mode: 0o755 });
    fs.symlinkSync(guard, path.join(bin, tool));
  }
  const mountinfo = path.join(sandbox, "mountinfo");
  fs.writeFileSync(mountinfo, [
    "22 1 8:1 / / rw,relatime - ext4 /dev/sda1 rw",
    `40 22 0:50 / ${remote.replaceAll(" ", "\\040")} rw,nosuid - fuse.rclone gdrive:data rw,user_id=0`
  ].join("\n") + "\n");
  env = { PATH: process.env.PATH, MEOWBERT_GUARD_MOUNTINFO: mountinfo, MEOWBERT_GUARD_REAL_DIR: realBin };
});

after(() => fs.rmSync(sandbox, { recursive: true, force: true }));

function run(tool, args, options = {}) {
  const result = spawnSync(path.join(sandbox, "bin", tool), args, {
    cwd: options.cwd ?? local,
    env: { ...env, ...options.env },
    input: options.input,
    stdio: [options.input === undefined ? "inherit" : "pipe", "pipe", "pipe"],
    encoding: "utf8"
  });
  return { ran: result.stdout.trim() === "ran", refused: result.status === 2 && result.stderr.includes("remote storage") };
}

test("recursive grep of a remote folder is refused", () => {
  assert.equal(run("grep", ["-rn", "hello", remote]).refused, true);
  assert.equal(run("grep", ["--recursive", "hello", path.join(remote, "docs")]).refused, true);
  assert.equal(run("grep", ["-r", "hello"], { cwd: remote }).refused, true);
});

test("grep that stays off remote folders runs", () => {
  assert.equal(run("grep", ["-rn", "hello", local]).ran, true);
  assert.equal(run("grep", ["hello", path.join(remote, "notes.txt")]).ran, true);
  assert.equal(run("grep", ["-c", "hello"], { cwd: remote, input: "hello\n" }).ran, true);
  assert.equal(run("grep", ["-e", "r", "notes.txt"], { cwd: remote }).ran, true);
});

test("rg of a remote folder is refused, and of a remote file or piped input runs", () => {
  assert.equal(run("rg", ["hello", remote]).refused, true);
  assert.equal(run("rg", ["--files"], { cwd: remote }).refused, true);
  assert.equal(run("rg", ["hello", path.join(remote, "notes.txt")]).ran, true);
  assert.equal(run("rg", ["hello"], { cwd: remote, input: "hello\n" }).ran, true);
  assert.equal(run("rg", ["hello", local]).ran, true);
});

test("find over a remote folder is refused unless it stays within two levels", () => {
  assert.equal(run("find", [remote, "-name", "*.txt"]).refused, true);
  assert.equal(run("find", ["-name", "*.txt"], { cwd: remote }).refused, true);
  assert.equal(run("find", [remote, "-maxdepth", "1", "-name", "*.txt"]).ran, true);
  assert.equal(run("find", [local, "-name", "*.txt"]).ran, true);
});

test("the override and a machine without rclone mounts run the real tool", () => {
  assert.equal(run("grep", ["-r", "hello", remote], { env: { MEOWBERT_SLOW_SEARCH: "1" } }).ran, true);
  const noRclone = path.join(sandbox, "mountinfo-local");
  fs.writeFileSync(noRclone, "22 1 8:1 / / rw,relatime - ext4 /dev/sda1 rw\n");
  assert.equal(run("grep", ["-r", "hello", remote], { env: { MEOWBERT_GUARD_MOUNTINFO: noRclone } }).ran, true);
});
