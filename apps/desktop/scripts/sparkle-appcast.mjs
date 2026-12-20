import { spawn } from "node:child_process";
import { createPrivateKey, createPublicKey } from "node:crypto";
import { copyFile, mkdtemp, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { downloadPriorMacArchives } from "./sparkle-prior-releases.mjs";

const require = createRequire(import.meta.url);
const config = require("../electron-builder.config.cjs");
const { version } = require("../package.json");

export const DEFAULT_MAXIMUM_DELTAS = 3;
const MAC_ARCHIVE_NAME = "Meowbert-desktop-mac-universal.zip";

export function validateSigningKey(privateKey, publicKey) {
  const seed = Buffer.from(privateKey?.trim() ?? "", "base64");
  if (seed.length !== 32) throw new Error("SPARKLE_ED_PRIVATE_KEY must contain the Sparkle Ed25519 private seed.");
  const key = createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]),
    format: "der", type: "pkcs8"
  });
  const derivedPublicKey = createPublicKey(key).export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  if (derivedPublicKey !== publicKey) throw new Error("Sparkle signing key does not match the public key embedded in the app.");
}

export function parseAppcastEnclosures(xml) {
  const enclosures = [];
  for (const match of xml.matchAll(/<enclosure\b([^>]*)\/?>/g)) {
    const attrs = match[1];
    const url = /\burl="([^"]+)"/.exec(attrs)?.[1] ?? null;
    const signature = /\bsparkle:edSignature="([^"]+)"/.exec(attrs)?.[1] ?? null;
    const deltaFrom = /\bsparkle:deltaFrom="([^"]+)"/.exec(attrs)?.[1] ?? null;
    enclosures.push({ url, signature, deltaFrom });
  }
  return enclosures;
}

function runSparkle(arguments_, privateKey) {
  const cli = path.join(path.dirname(require.resolve("electron-sparkle/package.json")), "dist/cli.js");
  const env = { ...process.env };
  delete env.SPARKLE_ED_PRIVATE_KEY;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...arguments_], { env, stdio: ["pipe", "inherit", "inherit"] });
    child.once("error", reject);
    child.stdin.on("error", () => {});
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`Sparkle tool exited with ${code}.`)));
    child.stdin.end(privateKey);
  });
}

async function copyUniqueArchive(sourcePath, stagingDir, reservedNames) {
  const baseName = path.basename(sourcePath);
  let targetName = baseName;
  let suffix = 1;
  while (reservedNames.has(targetName)) {
    targetName = `${baseName.replace(/\.zip$/i, "")}-prior-${suffix}.zip`;
    suffix += 1;
  }
  reservedNames.add(targetName);
  await copyFile(sourcePath, path.join(stagingDir, targetName));
}

async function verifyAndCollectOutputs({ staging, artifactsDirectory, downloadPrefix, privateKey }) {
  const appcast = path.join(staging, "appcast.xml");
  const xml = await readFile(appcast, "utf8");
  const enclosures = parseAppcastEnclosures(xml);
  const mainEnclosure = enclosures.find((entry) => !entry.deltaFrom);
  const expectedMainUrl = `${downloadPrefix}${MAC_ARCHIVE_NAME}`;
  if (!mainEnclosure || mainEnclosure.url !== expectedMainUrl || !mainEnclosure.signature) {
    throw new Error("Sparkle did not sign the main update archive.");
  }
  await runSparkle(["sign-update", "--verify", "--ed-key-file", "-", path.join(staging, MAC_ARCHIVE_NAME), mainEnclosure.signature], privateKey);

  const deltaFiles = [];
  for (const entry of enclosures.filter((item) => item.deltaFrom)) {
    if (!entry.url?.startsWith(downloadPrefix) || !entry.signature) {
      throw new Error(`Invalid Sparkle delta enclosure for ${entry.deltaFrom}.`);
    }
    const deltaFileName = decodeURIComponent(entry.url.slice(downloadPrefix.length));
    const stagedDelta = path.join(staging, deltaFileName);
    await runSparkle(["sign-update", "--verify", "--ed-key-file", "-", stagedDelta, entry.signature], privateKey);
    deltaFiles.push(deltaFileName);
  }

  await runSparkle(["sign-update", "--ed-key-file", "-", appcast], privateKey);
  await mkdir(artifactsDirectory, { recursive: true });
  for (const existing of await readdir(artifactsDirectory)) {
    if (existing.endsWith(".delta")) {
      await rm(path.join(artifactsDirectory, existing), { force: true });
    }
  }
  for (const deltaFileName of deltaFiles) {
    await copyFile(path.join(staging, deltaFileName), path.join(artifactsDirectory, deltaFileName));
  }
  const output = path.join(artifactsDirectory, "appcast.xml");
  await copyFile(appcast, output);
  return { output, deltaFiles };
}

export async function generateSparkleAppcast({
  artifactsDirectory,
  releaseTag,
  privateKey,
  publicKey = config.mac.extendInfo.SUPublicEDKey,
  priorArchivePaths = [],
  maximumDeltas = DEFAULT_MAXIMUM_DELTAS
}) {
  validateSigningKey(privateKey, publicKey);
  if (!/^desktop-[A-Za-z0-9][A-Za-z0-9._-]*$/.test(releaseTag ?? "")) throw new Error("A desktop release tag is required.");
  const publisher = config.publish[0];
  const downloadPrefix = `https://github.com/${publisher.owner}/${publisher.repo}/releases/download/${encodeURIComponent(releaseTag)}/`;
  await mkdir(artifactsDirectory, { recursive: true });
  const staging = await mkdtemp(path.join(artifactsDirectory, ".sparkle-"));
  try {
    const reservedNames = new Set([MAC_ARCHIVE_NAME]);
    await copyFile(path.join(artifactsDirectory, MAC_ARCHIVE_NAME), path.join(staging, MAC_ARCHIVE_NAME));
    for (const priorPath of priorArchivePaths) {
      await copyUniqueArchive(priorPath, staging, reservedNames);
    }
    const appcast = path.join(staging, "appcast.xml");
    await runSparkle([
      "generate-appcast", "--ed-key-file", "-", "--download-url-prefix", downloadPrefix,
      "--maximum-deltas", String(Math.max(0, Math.trunc(maximumDeltas))), "--maximum-versions", "1",
      "-o", appcast, staging
    ], privateKey);
    return await verifyAndCollectOutputs({ staging, artifactsDirectory, downloadPrefix, privateKey });
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

async function runCli() {
  const artifactsDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../dist-packages");
  const releaseTag = process.env.RELEASE_TAG ?? `desktop-v${version}`;
  const rawMax = Number(process.env.SPARKLE_MAXIMUM_DELTAS ?? DEFAULT_MAXIMUM_DELTAS);
  const maximumDeltas = Number.isFinite(rawMax) && rawMax >= 0 ? Math.trunc(rawMax) : DEFAULT_MAXIMUM_DELTAS;
  const publisher = config.publish[0];
  const repository = `${publisher.owner}/${publisher.repo}`;

  let priorDir = null;
  let priorArchivePaths = [];
  try {
    if (maximumDeltas > 0 && process.env.SPARKLE_SKIP_PRIOR_RELEASES !== "1") {
      await mkdir(artifactsDirectory, { recursive: true });
      priorDir = await mkdtemp(path.join(artifactsDirectory, ".sparkle-prior-"));
      priorArchivePaths = await downloadPriorMacArchives({
        repository,
        currentTag: releaseTag,
        currentVersion: version,
        archiveName: MAC_ARCHIVE_NAME,
        destinationDir: priorDir,
        maxCount: maximumDeltas,
        token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN
      });
    }
    const result = await generateSparkleAppcast({
      artifactsDirectory,
      releaseTag,
      privateKey: process.env.SPARKLE_ED_PRIVATE_KEY,
      priorArchivePaths,
      maximumDeltas
    });
    console.log(`Generated signed Sparkle appcast (${result.deltaFiles.length} delta(s)): ${result.deltaFiles.join(", ") || "none"}`);
  } finally {
    if (priorDir) await rm(priorDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  await runCli();
}
