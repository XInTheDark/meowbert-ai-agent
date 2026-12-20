import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { isValidSemver } from "./desktop-version.mjs";

export const MANAGED_SECTION_START = "<!-- desktop-release-pr:start -->";
export const MANAGED_SECTION_END = "<!-- desktop-release-pr:end -->";
const METADATA_PATTERN = /<!-- desktop-release-pr:meta (\{[^\n]*\}) -->/;

export const DEFAULT_DESKTOP_RELEASE_PR_CONFIG = Object.freeze({
  enabled: true,
  baseBranch: "main",
  prBranch: "release/desktop",
  autoMerge: Object.freeze({
    enabled: true,
    afterHours: 48,
    timerResetMode: "pr_created",
    requireCiPass: true,
    holdLabels: Object.freeze(["hold", "do-not-merge"])
  }),
  watchedPaths: Object.freeze([
    "apps/desktop/",
    "apps/web/",
    "packages/shared/",
    "packages/run-executor/",
    "prompt-texts/",
    "config/desktop-release.json",
    "config/desktop-release.cjs",
    "config/desktop-sparkle.json",
    "package.json"
  ]),
  watchHostSkills: true,
  watchRootLockfile: false,
  ignoredPatterns: Object.freeze([
    "**/*.test.*",
    "**/*.spec.*",
    "apps/desktop/README.md"
  ])
});

function normalizeStringArray(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  return value.filter((item) => typeof item === "string" && item.trim().length > 0).map((item) => item.trim());
}

export function normalizeDesktopReleasePrConfig(raw) {
  const defaults = DEFAULT_DESKTOP_RELEASE_PR_CONFIG;
  const auto = raw?.autoMerge ?? {};
  const afterHours = typeof auto.afterHours === "number" && Number.isFinite(auto.afterHours) && auto.afterHours >= 0
    ? auto.afterHours
    : defaults.autoMerge.afterHours;
  const timerResetMode = auto.timerResetMode === "last_commit" ? "last_commit" : "pr_created";
  return {
    enabled: typeof raw?.enabled === "boolean" ? raw.enabled : defaults.enabled,
    baseBranch: typeof raw?.baseBranch === "string" && raw.baseBranch.trim() ? raw.baseBranch.trim() : defaults.baseBranch,
    prBranch: typeof raw?.prBranch === "string" && raw.prBranch.trim() ? raw.prBranch.trim() : defaults.prBranch,
    autoMerge: {
      enabled: typeof auto.enabled === "boolean" ? auto.enabled : defaults.autoMerge.enabled,
      afterHours,
      timerResetMode,
      requireCiPass: typeof auto.requireCiPass === "boolean" ? auto.requireCiPass : defaults.autoMerge.requireCiPass,
      holdLabels: normalizeStringArray(auto.holdLabels, defaults.autoMerge.holdLabels)
    },
    watchedPaths: normalizeStringArray(raw?.watchedPaths, defaults.watchedPaths),
    watchHostSkills: typeof raw?.watchHostSkills === "boolean" ? raw.watchHostSkills : defaults.watchHostSkills,
    watchRootLockfile: typeof raw?.watchRootLockfile === "boolean" ? raw.watchRootLockfile : defaults.watchRootLockfile,
    ignoredPatterns: normalizeStringArray(raw?.ignoredPatterns, defaults.ignoredPatterns)
  };
}

export async function loadDesktopReleasePrConfig(repositoryRoot) {
  const configPath = path.join(repositoryRoot, "config/desktop-release-pr.json");
  try {
    const content = await readFile(configPath, "utf8");
    return normalizeDesktopReleasePrConfig(JSON.parse(content));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return normalizeDesktopReleasePrConfig({});
    }
    throw new Error(`Invalid config/desktop-release-pr.json: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function readHostSkillNames(repositoryRoot) {
  const skillsDir = path.join(repositoryRoot, "skills");
  const names = new Set();
  const entries = await readdir(skillsDir, { withFileTypes: true }).catch(() => []);
  await Promise.all(entries.map(async (entry) => {
    if (!entry.isDirectory()) return;
    const manifestPath = path.join(skillsDir, entry.name, "skill.json");
    const manifest = await readFile(manifestPath, "utf8").then(JSON.parse).catch(() => null);
    if (manifest?.host === "supported") names.add(entry.name);
  }));
  return names;
}

export function globToRegExp(pattern) {
  const normalized = pattern.replace(/\\/g, "/");
  let regex = "^";
  for (let index = 0; index < normalized.length; index += 1) {
    const char = normalized[index];
    if (char === "*" && normalized[index + 1] === "*") {
      if (normalized[index + 2] === "/") {
        regex += "(?:.*/)?";
        index += 2;
      } else {
        regex += ".*";
        index += 1;
      }
      continue;
    }
    if (char === "*") {
      regex += "[^/]*";
      continue;
    }
    if (char === "?") {
      regex += "[^/]";
      continue;
    }
    regex += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`${regex}$`);
}

export function isDesktopBundledPath(filePath, config, hostSkillNames = new Set()) {
  const normalized = filePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (!normalized) return false;
  if (config.ignoredPatterns.some((pattern) => globToRegExp(pattern).test(normalized))) {
    return false;
  }
  if (config.watchRootLockfile && normalized === "package-lock.json") {
    return true;
  }
  for (const watched of config.watchedPaths) {
    if (watched.endsWith("/") ? normalized.startsWith(watched) : normalized === watched) {
      return true;
    }
  }
  if (config.watchHostSkills && normalized.startsWith("skills/")) {
    const parts = normalized.split("/");
    const skillName = parts[1];
    const relative = parts.slice(2).join("/");
    if (!skillName || !relative) return false;
    return relative === "skill.json" || hostSkillNames.has(skillName);
  }
  return false;
}

const VERSION_BUMP_FILES = new Set(["apps/desktop/package.json", "package-lock.json"]);

export function isDesktopVersionBumpCommit(commit) {
  if (!commit || !Array.isArray(commit.files) || commit.files.length === 0) return false;
  const allVersionFiles = commit.files.every((file) => VERSION_BUMP_FILES.has(file.replace(/\\/g, "/")));
  if (!allVersionFiles) return false;
  return /^chore\(desktop\): (?:bump version to|release) /i.test(commit.subject ?? "");
}

export function classifyPathArea(filePath) {
  const normalized = filePath.replace(/\\/g, "/");
  if (normalized.startsWith("apps/desktop/")) return "desktop";
  if (normalized.startsWith("apps/web/")) return "web";
  if (normalized.startsWith("packages/run-executor/")) return "run-executor";
  if (normalized.startsWith("packages/shared/")) return "shared";
  if (normalized.startsWith("prompt-texts/")) return "prompts";
  if (normalized.startsWith("skills/")) return "host-skills";
  if (normalized.startsWith("config/")) return "config";
  return "deps";
}

export function selectReleaseCommits(commits, config, hostSkillNames = new Set()) {
  const selected = [];
  const allAreas = new Set();
  let touchesRunApiProtocol = false;
  for (const commit of commits) {
    if (isDesktopVersionBumpCommit(commit)) continue;
    const matchedFiles = commit.files.filter((file) => isDesktopBundledPath(file, config, hostSkillNames));
    if (matchedFiles.length === 0) continue;
    const areas = [...new Set(matchedFiles.map(classifyPathArea))].sort();
    areas.forEach((area) => allAreas.add(area));
    if (matchedFiles.includes("packages/shared/src/run-api.ts")) {
      touchesRunApiProtocol = true;
    }
    selected.push({ ...commit, matchedFiles, areas });
  }
  return {
    commits: selected,
    areas: [...allAreas].sort(),
    touchesRunApiProtocol
  };
}

export function parseDesktopTagVersion(tag) {
  const match = /^desktop-v?(.+)$/.exec(tag.trim());
  if (!match || !isValidSemver(match[1])) return null;
  return match[1];
}

export function compareSemverCore(left, right) {
  const a = left.split(/[+-]/)[0].split(".").map(Number);
  const b = right.split(/[+-]/)[0].split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function computeNextDesktopVersion(currentVersion, existingTags = [], now = new Date()) {
  if (!isValidSemver(currentVersion)) {
    throw new Error(`Current desktop version is not valid semver: ${currentVersion}`);
  }
  const [curYear, curMonth, curPatch] = currentVersion.split(/[+-]/)[0].split(".").map(Number);
  const utcYear = now.getUTCFullYear();
  const utcMonth = now.getUTCMonth() + 1;
  let major = curYear;
  let minor = curMonth;
  let patch = curPatch + 1;

  if (utcYear > curYear || (utcYear === curYear && utcMonth > curMonth)) {
    major = utcYear;
    minor = utcMonth;
    patch = 1;
  }

  const tagSet = new Set(existingTags);
  let candidate = `${major}.${minor}.${patch}`;
  while (tagSet.has(`desktop-v${candidate}`) || tagSet.has(`desktop-${candidate}`)) {
    patch += 1;
    candidate = `${major}.${minor}.${patch}`;
  }
  return candidate;
}

export function evaluateAutoMergeEligibility({ pr, config, now = new Date(), lastRelevantCommitAt = null, ciStatus = "passing" }) {
  const auto = config.autoMerge;
  if (!auto.enabled) {
    return { eligible: false, reason: "auto_merge_disabled", eligibleAt: null, pausedBy: "config" };
  }
  const referenceSource = auto.timerResetMode === "last_commit" && lastRelevantCommitAt
    ? lastRelevantCommitAt
    : pr.createdAt;
  const referenceMs = Date.parse(referenceSource);
  if (!Number.isFinite(referenceMs)) {
    return { eligible: false, reason: "invalid_timestamp", eligibleAt: null, pausedBy: null };
  }
  const eligibleAt = new Date(referenceMs + auto.afterHours * 3_600_000).toISOString();
  if (pr.isDraft) {
    return { eligible: false, reason: "paused_draft", eligibleAt, pausedBy: "draft" };
  }
  const holdSet = new Set(auto.holdLabels.map((label) => label.toLowerCase()));
  const matchedLabel = (pr.labels ?? []).find((label) => holdSet.has(label.toLowerCase()));
  if (matchedLabel) {
    return { eligible: false, reason: "paused_label", eligibleAt, pausedBy: `label:${matchedLabel}` };
  }
  if (now.getTime() < Date.parse(eligibleAt)) {
    return { eligible: false, reason: "waiting_timer", eligibleAt, pausedBy: null };
  }
  if (auto.requireCiPass && ciStatus !== "passing") {
    return { eligible: false, reason: `ci_${ciStatus}`, eligibleAt, pausedBy: null };
  }
  return { eligible: true, reason: "ready", eligibleAt, pausedBy: null };
}

export function renderReleasePrTitle(version) {
  return `chore(desktop): release ${version}`;
}

export function renderReleaseNotes(commits, { baseTag, repository, headSha }) {
  const lines = commits.map((commit) => {
    const shortSha = commit.sha.slice(0, 7);
    const areaText = commit.areas.length > 0 ? ` _(${commit.areas.join(", ")})_` : "";
    return `- ${commit.subject} (\`${shortSha}\`)${areaText}`;
  });
  if (baseTag && repository && headSha) {
    lines.push("", `**Full Changelog**: https://github.com/${repository}/compare/${baseTag}...${headSha.slice(0, 7)}`);
  }
  return lines.join("\n");
}

function formatAutoMergeSummary(config, eligibility) {
  if (!config.autoMerge.enabled) {
    return "Auto-merge is disabled in `config/desktop-release-pr.json`. Merge this PR manually to publish.";
  }
  const deadline = eligibility.eligibleAt
    ? `\`${eligibility.eligibleAt.replace("T", " ").replace(/\.\d{3}Z$/, " UTC")}\``
    : `\`${config.autoMerge.afterHours}h\` after opening`;
  const holdText = config.autoMerge.holdLabels.map((label) => `\`${label}\``).join(" or ");
  if (eligibility.pausedBy === "draft") {
    return `Auto-merge is **paused** while this PR is a draft. Mark ready for review to resume (target: ${deadline}).`;
  }
  if (eligibility.pausedBy?.startsWith("label:")) {
    return `Auto-merge is **paused** by label \`${eligibility.pausedBy.slice(6)}\`. Remove it to resume (target: ${deadline}).`;
  }
  const timerNote = config.autoMerge.timerResetMode === "last_commit"
    ? `${config.autoMerge.afterHours}h after the latest desktop-relevant commit`
    : `${config.autoMerge.afterHours}h after this PR opened`;
  const ciNote = config.autoMerge.requireCiPass ? " once CI passes on `main`" : "";
  return `Scheduled to auto-merge after ${deadline} (${timerNote}${ciNote}). Merge now to ship immediately, or add ${holdText} (or convert to draft) to pause.`;
}

export function renderManagedPrSection({
  version,
  tag,
  baseTag,
  baseSha,
  repository,
  commits,
  areas,
  touchesRunApiProtocol,
  config,
  eligibility
}) {
  const meta = JSON.stringify({ version, tag, baseTag, baseSha });
  const lines = [
    MANAGED_SECTION_START,
    `<!-- desktop-release-pr:meta ${meta} -->`,
    `## Meowbert Desktop \`${version}\``,
    "",
    `Merging this PR tags \`${tag}\` and publishes macOS + Windows desktop builds automatically.`,
    "",
    `- **Version**: \`${version}\` (\`${tag}\`)`,
    `- **Previous tag**: ${baseTag ? `\`${baseTag}\`` : "_none_"}`,
    `- **Affected areas**: ${areas.map((area) => `\`${area}\``).join(", ")}`,
    `- **Auto-merge**: ${formatAutoMergeSummary(config, eligibility)}`
  ];
  if (touchesRunApiProtocol) {
    lines.push("", "> [!IMPORTANT]", "> `packages/shared/src/run-api.ts` changed in this batch. Review `RUN_API_PROTOCOL_VERSION` compatibility before merging.");
  }
  lines.push("", `### Changes (${commits.length})`, "", renderReleaseNotes(commits, { baseTag, repository, headSha: baseSha }), MANAGED_SECTION_END);
  return lines.join("\n");
}

export function mergePrBodyWithManagedSection(existingBody, managedSection) {
  const current = (existingBody ?? "").trim();
  if (!current) return managedSection;
  const start = current.indexOf(MANAGED_SECTION_START);
  const end = current.indexOf(MANAGED_SECTION_END);
  if (start !== -1 && end !== -1 && end >= start) {
    const before = current.slice(0, start).trimEnd();
    const after = current.slice(end + MANAGED_SECTION_END.length).trimStart();
    return [before, managedSection, after].filter(Boolean).join("\n\n");
  }
  return `${current}\n\n${managedSection}`;
}

export function parseReleasePrMetadata(body) {
  const match = METADATA_PATTERN.exec(body ?? "");
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}
