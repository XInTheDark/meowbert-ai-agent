import { createWriteStream } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const DEFAULT_TIMEOUT_MS = 180_000;

function sanitizeTagForFileName(tag) {
  return String(tag).replace(/[^A-Za-z0-9._-]+/g, "_");
}

function releaseTimestamp(release) {
  const value = Date.parse(release?.published_at || release?.created_at || "");
  return Number.isFinite(value) ? value : 0;
}

export function selectPriorMacReleases(releases, { currentTag, currentVersion = "", archiveName, maxCount = 3 }) {
  if (!Array.isArray(releases) || maxCount <= 0) return [];
  const allowPrerelease = currentVersion.includes("-");
  const eligible = [];
  for (const release of releases) {
    if (!release || release.draft) continue;
    if (release.tag_name === currentTag) continue;
    if (!allowPrerelease && release.prerelease) continue;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const asset = assets.find((item) => item?.name === archiveName && Number(item?.size) > 0 && item?.browser_download_url);
    if (!asset) continue;
    eligible.push({
      tag: release.tag_name,
      publishedAt: releaseTimestamp(release),
      downloadUrl: asset.browser_download_url,
      fileName: `${archiveName.replace(/\.zip$/i, "")}-${sanitizeTagForFileName(release.tag_name)}.zip`
    });
  }
  eligible.sort((left, right) => right.publishedAt - left.publishedAt);
  return eligible.slice(0, maxCount);
}

function buildHeaders(token, accept) {
  const headers = {
    "user-agent": "meowbert-desktop-sparkle-appcast",
    ...(accept ? { accept } : {})
  };
  if (token?.trim()) {
    headers.authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

export async function downloadPriorMacArchives({
  repository,
  currentTag,
  currentVersion = "",
  archiveName = "Meowbert-desktop-mac-universal.zip",
  destinationDir,
  maxCount = 3,
  token,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  logger = console
}) {
  if (maxCount <= 0) return [];
  let releases;
  try {
    const response = await fetchImpl(
      `https://api.github.com/repos/${repository}/releases?per_page=20`,
      { headers: buildHeaders(token, "application/vnd.github+json"), signal: AbortSignal.timeout(30_000) }
    );
    if (!response.ok) {
      logger.warn(`Skipping Sparkle deltas: could not list prior releases from ${repository} (HTTP ${response.status}).`);
      return [];
    }
    releases = await response.json();
  } catch (error) {
    logger.warn(`Skipping Sparkle deltas: failed to query prior releases (${error instanceof Error ? error.message : String(error)}).`);
    return [];
  }

  const selected = selectPriorMacReleases(releases, { currentTag, currentVersion, archiveName, maxCount });
  const downloaded = [];
  for (const item of selected) {
    const destination = path.join(destinationDir, item.fileName);
    try {
      const response = await fetchImpl(item.downloadUrl, {
        headers: buildHeaders(token),
        redirect: "follow",
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`);
      }
      await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
      downloaded.push(destination);
      logger.log(`Downloaded prior macOS archive for Sparkle delta: ${item.tag}`);
    } catch (error) {
      await rm(destination, { force: true }).catch(() => undefined);
      logger.warn(`Skipping prior archive ${item.tag}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return downloaded;
}
