import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import {
  generateSparkleAppcast,
  parseAppcastEnclosures,
  validateSigningKey
} from "./sparkle-appcast.mjs";
import {
  downloadPriorMacArchives,
  selectPriorMacReleases
} from "./sparkle-prior-releases.mjs";

const execFileAsync = promisify(execFile);
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const seed = privateKey.export({ format: "der", type: "pkcs8" }).subarray(-32).toString("base64");
const publicBytes = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

test("accepts the signing seed paired with the app's embedded verification key", () => {
  assert.doesNotThrow(() => validateSigningKey(seed, publicBytes));
});

test("rejects a missing or invalid signing secret before generating a feed", () => {
  for (const value of [undefined, "", "not a signing key"]) {
    assert.throws(() => validateSigningKey(value, publicBytes), /SPARKLE_ED_PRIVATE_KEY/);
  }
});

test("rejects a different signing key so existing installations can verify updates", () => {
  assert.throws(() => validateSigningKey(seed, Buffer.alloc(32).toString("base64")), /does not match/);
});

test("fails before writing artifacts when release signing is not configured", async () => {
  await assert.rejects(generateSparkleAppcast({ artifactsDirectory: "/does-not-exist", releaseTag: "desktop-v1.0.0" }), /SPARKLE_ED_PRIVATE_KEY/);
});

test("selects up to three newest published prior macOS releases matching channel rules", () => {
  const mkRelease = (tag, publishedAt, options = {}) => ({
    tag_name: tag,
    draft: options.draft ?? false,
    prerelease: options.prerelease ?? false,
    published_at: publishedAt,
    assets: options.noAsset ? [] : [{
      name: "Meowbert-desktop-mac-universal.zip",
      size: options.size ?? 1234,
      browser_download_url: `https://example.test/${tag}/Meowbert-desktop-mac-universal.zip`
    }]
  });

  const releases = [
    mkRelease("desktop-v2026.12.10", "2026-12-20T10:00:00Z"),
    mkRelease("desktop-v2026.12.11-draft", "2026-12-21T10:00:00Z", { draft: true }),
    mkRelease("desktop-v2026.12.10-beta.1", "2026-12-19T12:00:00Z", { prerelease: true }),
    mkRelease("desktop-v2026.12.9", "2026-12-19T10:00:00Z"),
    mkRelease("desktop-v2026.12.8", "2026-12-18T10:00:00Z", { noAsset: true }),
    mkRelease("desktop-v2026.12.7", "2026-12-17T10:00:00Z"),
    mkRelease("desktop-v2026.12.6", "2026-12-16T10:00:00Z"),
    mkRelease("desktop-v2026.12.5", "2026-12-15T10:00:00Z")
  ];

  const stable = selectPriorMacReleases(releases, {
    currentTag: "desktop-v2026.12.10",
    currentVersion: "2026.12.10",
    archiveName: "Meowbert-desktop-mac-universal.zip",
    maxCount: 3
  });
  assert.deepEqual(stable.map((entry) => entry.tag), [
    "desktop-v2026.12.9",
    "desktop-v2026.12.7",
    "desktop-v2026.12.6"
  ]);

  const beta = selectPriorMacReleases(releases, {
    currentTag: "desktop-v2026.12.10-beta.2",
    currentVersion: "2026.12.10-beta.2",
    archiveName: "Meowbert-desktop-mac-universal.zip",
    maxCount: 2
  });
  assert.deepEqual(beta.map((entry) => entry.tag), [
    "desktop-v2026.12.10",
    "desktop-v2026.12.10-beta.1"
  ]);
});

test("downloads available prior archives and skips failed ones without aborting", async (context) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "meowbert-prior-dl-"));
  context.after(() => rm(dir, { recursive: true, force: true }));

  const releases = [
    {
      tag_name: "desktop-v2026.12.9",
      draft: false,
      prerelease: false,
      published_at: "2026-12-19T10:00:00Z",
      assets: [{ name: "Meowbert-desktop-mac-universal.zip", size: 100, browser_download_url: "https://example.test/ok.zip" }]
    },
    {
      tag_name: "desktop-v2026.12.8",
      draft: false,
      prerelease: false,
      published_at: "2026-12-18T10:00:00Z",
      assets: [{ name: "Meowbert-desktop-mac-universal.zip", size: 100, browser_download_url: "https://example.test/fail.zip" }]
    }
  ];

  const fakeFetch = async (url) => {
    if (String(url).includes("/releases?per_page=")) {
      return new Response(JSON.stringify(releases), { status: 200 });
    }
    if (String(url).endsWith("/ok.zip")) {
      return new Response(Buffer.from("zip-bytes"), { status: 200 });
    }
    return new Response("missing", { status: 404 });
  };

  const warnings = [];
  const files = await downloadPriorMacArchives({
    repository: "test/releases",
    currentTag: "desktop-v2026.12.10",
    currentVersion: "2026.12.10",
    destinationDir: dir,
    maxCount: 3,
    fetchImpl: fakeFetch,
    logger: { log() {}, warn: (msg) => warnings.push(msg) }
  });

  assert.equal(files.length, 1);
  assert.equal(await readFile(files[0], "utf8"), "zip-bytes");
  assert.equal(warnings.length, 1);
});

test("parses main and delta enclosures from appcast XML", () => {
  const xml = `
    <enclosure url="https://example.test/Meowbert-desktop-mac-universal.zip" sparkle:edSignature="mainSig"/>
    <sparkle:deltas>
      <enclosure url="https://example.test/Meowbert2026.12.10-2026.12.9.delta" sparkle:deltaFrom="2026.12.9" sparkle:edSignature="deltaSig"/>
    </sparkle:deltas>
  `;
  assert.deepEqual(parseAppcastEnclosures(xml), [
    { url: "https://example.test/Meowbert-desktop-mac-universal.zip", signature: "mainSig", deltaFrom: null },
    { url: "https://example.test/Meowbert2026.12.10-2026.12.9.delta", signature: "deltaSig", deltaFrom: "2026.12.9" }
  ]);
});

test("generates signed Sparkle delta files alongside appcast.xml on macOS", { skip: process.platform !== "darwin" }, async (context) => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), "meowbert-sparkle-deltas-"));
  context.after(() => rm(tmp, { recursive: true, force: true }));
  const artifactsDir = path.join(tmp, "dist-packages");
  const priorDir = path.join(tmp, "prior");
  await mkdir(artifactsDir, { recursive: true });
  await mkdir(priorDir, { recursive: true });
  await writeFile(path.join(artifactsDir, "stale.delta"), "stale");

  const sharedBlob = randomBytes(512 * 1024);
  async function createAppZip(version, text, targetZip) {
    const buildDir = path.join(tmp, `app-${version}`);
    const macOsDir = path.join(buildDir, "Meowbert.app/Contents/MacOS");
    await mkdir(macOsDir, { recursive: true });
    await writeFile(path.join(buildDir, "Meowbert.app/Contents/Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>ai.meowbert.desktop</string>
  <key>CFBundleName</key><string>Meowbert</string>
  <key>CFBundleExecutable</key><string>Meowbert</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>SUPublicEDKey</key><string>${publicBytes}</string>
</dict></plist>\n`);
    await writeFile(path.join(macOsDir, "Meowbert"), `#!/bin/sh\necho "${text}"\n`, { mode: 0o755 });
    await writeFile(path.join(buildDir, "Meowbert.app/Contents/Shared.bin"), sharedBlob);
    await writeFile(path.join(buildDir, "Meowbert.app/Contents/Version.txt"), text);
    await execFileAsync("/usr/bin/ditto", ["-c", "-k", "--keepParent", path.join(buildDir, "Meowbert.app"), targetZip]);
  }

  const prior8 = path.join(priorDir, "Meowbert-desktop-mac-universal-desktop-v2026.12.8.zip");
  const prior9 = path.join(priorDir, "Meowbert-desktop-mac-universal-desktop-v2026.12.9.zip");
  const current10 = path.join(artifactsDir, "Meowbert-desktop-mac-universal.zip");
  await createAppZip("2026.12.8", "v8", prior8);
  await createAppZip("2026.12.9", "v9", prior9);
  await createAppZip("2026.12.10", "v10", current10);

  const result = await generateSparkleAppcast({
    artifactsDirectory: artifactsDir,
    releaseTag: "desktop-v2026.12.10",
    privateKey: seed,
    publicKey: publicBytes,
    priorArchivePaths: [prior9, prior8],
    maximumDeltas: 3
  });

  assert.equal(result.deltaFiles.length, 2);
  const files = await readdir(artifactsDir);
  assert.ok(!files.includes("stale.delta"), "stale delta should be removed");
  for (const deltaFile of result.deltaFiles) {
    assert.ok(files.includes(deltaFile), `missing delta file: ${deltaFile}`);
  }
  const xml = await readFile(result.output, "utf8");
  const enclosures = parseAppcastEnclosures(xml);
  assert.equal(enclosures.filter((entry) => !entry.deltaFrom).length, 1);
  assert.deepEqual(enclosures.filter((entry) => entry.deltaFrom).map((entry) => entry.deltaFrom).sort(), ["2026.12.8", "2026.12.9"]);
});
