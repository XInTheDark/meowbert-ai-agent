import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { isValidSemver, setDesktopVersion } from "./desktop-version.mjs";
import {
  compareSemverCore,
  computeNextDesktopVersion,
  evaluateAutoMergeEligibility,
  loadDesktopReleasePrConfig,
  mergePrBodyWithManagedSection,
  parseDesktopTagVersion,
  readHostSkillNames,
  renderManagedPrSection,
  renderReleaseNotes,
  renderReleasePrTitle,
  selectReleaseCommits
} from "./desktop-release-pr-lib.mjs";

const execFileAsync = promisify(execFile);
const REPOSITORY_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function execCmd(command, args, options = {}) {
  try {
    const result = await execFileAsync(command, args, {
      cwd: options.cwd ?? REPOSITORY_ROOT,
      env: options.env ?? process.env,
      maxBuffer: 20 * 1024 * 1024
    });
    return result.stdout.trim();
  } catch (error) {
    const stderr = error && typeof error === "object" && "stderr" in error ? String(error.stderr).trim() : "";
    const stdout = error && typeof error === "object" && "stdout" in error ? String(error.stdout).trim() : "";
    throw new Error(stderr || stdout || `${command} ${args.join(" ")} failed`);
  }
}

async function git(args, cwd = REPOSITORY_ROOT) {
  return execCmd("git", args, { cwd });
}

async function gh(args) {
  return execCmd("gh", args);
}

async function writeGithubOutput(values) {
  const outputFile = process.env.GITHUB_OUTPUT;
  if (!outputFile) return;
  const lines = [];
  for (const [key, rawValue] of Object.entries(values)) {
    const value = String(rawValue ?? "");
    if (!value.includes("\n")) {
      lines.push(`${key}=${value}`);
      continue;
    }
    const delimiter = `EOF_${randomBytes(8).toString("hex")}`;
    lines.push(`${key}<<${delimiter}`, value, delimiter);
  }
  await appendFile(outputFile, `${lines.join("\n")}\n`);
}

async function resolveRepositorySlug() {
  if (process.env.GITHUB_REPOSITORY?.trim()) return process.env.GITHUB_REPOSITORY.trim();
  return gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]);
}

async function listAllDesktopTags(cwd = REPOSITORY_ROOT) {
  const output = await git(["tag", "--list", "desktop-*"], cwd);
  return output ? output.split("\n").map((line) => line.trim()).filter(Boolean) : [];
}

export async function findLatestMergedDesktopTag(ref = "HEAD", cwd = REPOSITORY_ROOT) {
  const output = await git(["tag", "--merged", ref, "--list", "desktop-*"], cwd);
  const tags = output ? output.split("\n").map((line) => line.trim()).filter(Boolean) : [];
  const parsed = tags
    .map((tag) => ({ tag, version: parseDesktopTagVersion(tag) }))
    .filter((entry) => entry.version !== null);
  if (parsed.length === 0) return null;
  parsed.sort((left, right) => compareSemverCore(right.version, left.version));
  return parsed[0];
}

export async function readCommitsSinceTag(baseTag, headRef = "HEAD", cwd = REPOSITORY_ROOT) {
  const range = baseTag ? `${baseTag}..${headRef}` : headRef;
  const logOutput = await git(["log", "--first-parent", "--format=%H%x1f%cI%x1f%s", range], cwd);
  if (!logOutput) return [];
  const commits = [];
  for (const line of logOutput.split("\n")) {
    const [sha, committedAt, ...subjectParts] = line.split("\x1f");
    if (!sha) continue;
    const filesOutput = await git(
      ["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", "-m", "--first-parent", sha],
      cwd
    );
    const files = filesOutput ? filesOutput.split("\n").map((file) => file.trim()).filter(Boolean) : [];
    commits.push({ sha, committedAt, subject: subjectParts.join("\x1f"), files });
  }
  return commits;
}

async function readVersionAtRef(ref, cwd = REPOSITORY_ROOT) {
  const raw = await git(["show", `${ref}:apps/desktop/package.json`], cwd);
  const parsed = JSON.parse(raw);
  if (typeof parsed?.version !== "string" || !isValidSemver(parsed.version)) {
    throw new Error(`Invalid desktop version at ${ref}: ${parsed?.version}`);
  }
  return parsed.version;
}

async function findOpenReleasePr(repo, config) {
  const raw = await gh([
    "pr", "list",
    "--repo", repo,
    "--base", config.baseBranch,
    "--head", config.prBranch,
    "--state", "open",
    "--limit", "1",
    "--json", "number,url,title,body,createdAt,isDraft,labels,headRefOid"
  ]);
  const prs = JSON.parse(raw || "[]");
  if (!Array.isArray(prs) || prs.length === 0) return null;
  const pr = prs[0];
  return {
    ...pr,
    labels: Array.isArray(pr.labels) ? pr.labels.map((item) => item?.name).filter(Boolean) : []
  };
}

async function checkCiStatusForCommit(repo, baseBranch, sha) {
  const endpoint = `repos/${repo}/actions/workflows/ci.yml/runs?branch=${encodeURIComponent(baseBranch)}&head_sha=${encodeURIComponent(sha)}&per_page=10`;
  const raw = await gh(["api", endpoint]);
  const runs = JSON.parse(raw || "{}").workflow_runs ?? [];
  if (!Array.isArray(runs) || runs.length === 0) return "missing";
  if (runs.some((run) => run.status === "completed" && run.conclusion === "success")) return "passing";
  if (runs.some((run) => run.status !== "completed")) return "pending";
  return "failing";
}

async function pushReleaseBranch({ baseSha, version, prBranch }) {
  const remoteRef = `origin/${prBranch}`;
  const existingHead = await git(["rev-parse", "--verify", "--quiet", remoteRef]).catch(() => "");
  if (existingHead) {
    const existingParent = await git(["rev-parse", `${existingHead}^`]).catch(() => "");
    const existingVersion = await readVersionAtRef(existingHead).catch(() => "");
    if (existingParent === baseSha && existingVersion === version) {
      return existingHead;
    }
  }

  const worktreeDir = await mkdtemp(path.join(os.tmpdir(), "meowbert-release-pr-"));
  try {
    await git(["worktree", "add", "--detach", worktreeDir, baseSha]);
    await setDesktopVersion(version, {
      packagePath: path.join(worktreeDir, "apps/desktop/package.json"),
      lockPath: path.join(worktreeDir, "package-lock.json")
    });
    await git(["config", "user.name", "github-actions[bot]"], worktreeDir);
    await git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"], worktreeDir);
    await git([
      "commit", "--only",
      "-m", `chore(desktop): bump version to ${version}`,
      "--", "apps/desktop/package.json", "package-lock.json"
    ], worktreeDir);
    const newSha = await git(["rev-parse", "HEAD"], worktreeDir);
    await git(["push", "--force", "origin", `${newSha}:refs/heads/${prBranch}`], worktreeDir);
    return newSha;
  } finally {
    await git(["worktree", "remove", "--force", worktreeDir]).catch(() => undefined);
    await rm(worktreeDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function closeObsoleteReleasePr(repo, pr, baseTag) {
  const comment = baseTag
    ? `Closing obsolete desktop release PR: no unreleased desktop changes remain after \`${baseTag}\`.`
    : "Closing obsolete desktop release PR: no unreleased desktop changes remain.";
  await gh(["pr", "close", String(pr.number), "--repo", repo, "--delete-branch", "--comment", comment]);
  console.log(`Closed obsolete Release PR #${pr.number}.`);
}

async function ensureReleaseTag({ version, targetSha }) {
  const tag = `desktop-v${version}`;
  const existing = await git(["rev-list", "-n", "1", `refs/tags/${tag}`]).catch(() => "");
  if (existing) {
    if (existing !== targetSha) {
      throw new Error(`Tag ${tag} already exists at ${existing}, expected ${targetSha}.`);
    }
    console.log(`Tag ${tag} already points to ${targetSha}.`);
    return tag;
  }
  await git(["config", "user.name", "github-actions[bot]"]);
  await git(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
  await git(["tag", "-a", tag, "-m", `Meowbert Desktop ${version}`, targetSha]);
  await git(["push", "origin", `refs/tags/${tag}`]);
  console.log(`Created and pushed tag ${tag} at ${targetSha}.`);
  return tag;
}

async function syncReleasePr({ repo, config, now = new Date() }) {
  await git(["fetch", "origin", config.baseBranch, "--tags"]);
  await git(["fetch", "origin", config.prBranch]).catch(() => undefined);
  const baseRef = `origin/${config.baseBranch}`;
  const baseSha = await git(["rev-parse", baseRef]);
  const allTags = await listAllDesktopTags();
  const currentVersion = await readVersionAtRef(baseRef);
  const latestMerged = await findLatestMergedDesktopTag(baseRef);
  const openPr = await findOpenReleasePr(repo, config);

  const currentIsTagged = allTags.includes(`desktop-v${currentVersion}`) || allTags.includes(`desktop-${currentVersion}`);
  if (!currentIsTagged) {
    console.log(`Desktop version ${currentVersion} on ${config.baseBranch} is not tagged yet; assuming a release is already in progress.`);
    return { status: "release_in_progress", pr: openPr, baseSha, latestMerged };
  }

  const rawCommits = await readCommitsSinceTag(latestMerged?.tag ?? null, baseRef);
  const hostSkills = await readHostSkillNames(REPOSITORY_ROOT);
  const selection = selectReleaseCommits(rawCommits, config, hostSkills);

  if (selection.commits.length === 0) {
    if (openPr) await closeObsoleteReleasePr(repo, openPr, latestMerged?.tag ?? null);
    else console.log("No desktop-bundled changes since last release tag.");
    return { status: "no_changes", pr: null, baseSha, latestMerged };
  }

  const nextVersion = computeNextDesktopVersion(currentVersion, allTags, now);
  const nextTag = `desktop-v${nextVersion}`;
  const headSha = await pushReleaseBranch({ baseSha, version: nextVersion, prBranch: config.prBranch });
  const lastRelevantCommitAt = selection.commits[0]?.committedAt ?? null;
  const prSnapshot = openPr ?? { createdAt: now.toISOString(), isDraft: false, labels: [] };
  const eligibility = evaluateAutoMergeEligibility({
    pr: prSnapshot, config, now, lastRelevantCommitAt, ciStatus: "passing"
  });
  const managed = renderManagedPrSection({
    version: nextVersion, tag: nextTag, baseTag: latestMerged?.tag ?? null, baseSha,
    repository: repo, commits: selection.commits, areas: selection.areas,
    touchesRunApiProtocol: selection.touchesRunApiProtocol, config, eligibility
  });
  const title = renderReleasePrTitle(nextVersion);
  const body = mergePrBodyWithManagedSection(openPr?.body ?? "", managed);
  const tempBodyFile = path.join(os.tmpdir(), `desktop-release-pr-body-${randomBytes(6).toString("hex")}.md`);
  await writeFile(tempBodyFile, `${body}\n`);
  try {
    if (!openPr) {
      const url = await gh([
        "pr", "create", "--repo", repo,
        "--base", config.baseBranch, "--head", config.prBranch,
        "--title", title, "--body-file", tempBodyFile
      ]);
      console.log(`Opened Release PR for ${nextVersion}: ${url}`);
      const created = await findOpenReleasePr(repo, config);
      return { status: "created", pr: created, version: nextVersion, tag: nextTag, headSha, baseSha, selection, latestMerged };
    }
    if (openPr.title !== title || openPr.body.trim() !== body.trim()) {
      await gh(["pr", "edit", String(openPr.number), "--repo", repo, "--title", title, "--body-file", tempBodyFile]);
      console.log(`Updated Release PR #${openPr.number} for ${nextVersion}.`);
    } else {
      console.log(`Release PR #${openPr.number} is already up to date for ${nextVersion}.`);
    }
    return {
      status: "updated",
      pr: { ...openPr, title, body, headRefOid: headSha },
      version: nextVersion, tag: nextTag, headSha, baseSha, selection, latestMerged
    };
  } finally {
    await rm(tempBodyFile, { force: true }).catch(() => undefined);
  }
}

async function runSync() {
  const config = await loadDesktopReleasePrConfig(REPOSITORY_ROOT);
  if (!config.enabled) {
    console.log("Desktop Release PR automation is disabled in config/desktop-release-pr.json.");
    return;
  }
  const repo = await resolveRepositorySlug();
  await syncReleasePr({ repo, config });
}

function parseOptionValue(args, flag) {
  const index = args.indexOf(flag);
  if (index === -1 || index + 1 >= args.length) return null;
  return args[index + 1]?.trim() || null;
}

async function runAutoMerge(args) {
  const ciVerifiedSha = parseOptionValue(args, "--ci-verified-sha");
  const config = await loadDesktopReleasePrConfig(REPOSITORY_ROOT);
  if (!config.enabled) {
    console.log("Desktop Release PR automation is disabled in config/desktop-release-pr.json.");
    await writeGithubOutput({ should_publish: "false", needs_fallback_ci: "false" });
    return;
  }
  const repo = await resolveRepositorySlug();
  const synced = await syncReleasePr({ repo, config });
  if (!synced.pr || !synced.version) {
    await writeGithubOutput({ should_publish: "false", needs_fallback_ci: "false" });
    return;
  }
  const ciVerifiedForHead = Boolean(ciVerifiedSha && ciVerifiedSha === synced.baseSha);
  const ciStatus = !config.autoMerge.requireCiPass || ciVerifiedForHead
    ? "passing"
    : await checkCiStatusForCommit(repo, config.baseBranch, synced.baseSha);
  const eligibility = evaluateAutoMergeEligibility({
    pr: synced.pr,
    config,
    now: new Date(),
    lastRelevantCommitAt: synced.selection.commits[0]?.committedAt ?? null,
    ciStatus
  });
  console.log(`Auto-merge evaluation for PR #${synced.pr.number}: ${eligibility.reason} (deadline: ${eligibility.eligibleAt ?? "n/a"})`);
  if (!eligibility.eligible) {
    await writeGithubOutput({
      should_publish: "false",
      needs_fallback_ci: eligibility.reason === "ci_missing" ? "true" : "false",
      pr_number: synced.pr.number,
      base_sha: synced.baseSha
    });
    return;
  }

  await gh([
    "pr", "merge", String(synced.pr.number),
    "--repo", repo, "--squash", "--delete-branch",
    "--match-head-commit", synced.headSha
  ]);
  const mergeSha = await gh([
    "pr", "view", String(synced.pr.number),
    "--repo", repo, "--json", "mergeCommit", "--jq", ".mergeCommit.oid"
  ]);
  await git(["fetch", "origin", config.baseBranch, "--tags"]);
  const tag = await ensureReleaseTag({ version: synced.version, targetSha: mergeSha });
  const notes = renderReleaseNotes(synced.selection.commits, {
    baseTag: synced.latestMerged?.tag ?? null,
    repository: repo,
    headSha: synced.baseSha
  });
  await writeGithubOutput({
    should_publish: "true",
    needs_fallback_ci: "false",
    release_tag: tag,
    release_ref: mergeSha,
    release_notes: notes
  });
}

async function runOnMerge() {
  const config = await loadDesktopReleasePrConfig(REPOSITORY_ROOT);
  const repo = await resolveRepositorySlug();
  const mergeSha = process.env.PR_MERGE_COMMIT_SHA?.trim();
  const prHeadRef = process.env.PR_HEAD_REF?.trim();
  const prHeadRepo = process.env.PR_HEAD_REPO?.trim();
  if (!mergeSha || prHeadRef !== config.prBranch || (prHeadRepo && prHeadRepo !== repo)) {
    console.log("Merged PR is not a trusted desktop release PR; skipping.");
    await writeGithubOutput({ should_publish: "false" });
    return;
  }

  await git(["fetch", "origin", config.baseBranch, "--tags"]);
  const version = await readVersionAtRef(mergeSha);
  const parentSha = await git(["rev-parse", `${mergeSha}^`]).catch(() => "");
  const previousTag = parentSha ? await findLatestMergedDesktopTag(parentSha) : null;
  const hostSkills = await readHostSkillNames(REPOSITORY_ROOT);
  const rawCommits = parentSha ? await readCommitsSinceTag(previousTag?.tag ?? null, parentSha) : [];
  const selection = selectReleaseCommits(rawCommits, config, hostSkills);
  const tag = await ensureReleaseTag({ version, targetSha: mergeSha });
  await git(["push", "origin", "--delete", config.prBranch]).catch(() => undefined);
  const notes = renderReleaseNotes(selection.commits, {
    baseTag: previousTag?.tag ?? null,
    repository: repo,
    headSha: parentSha || mergeSha
  });
  await writeGithubOutput({
    should_publish: "true",
    release_tag: tag,
    release_ref: mergeSha,
    release_notes: notes
  });
}

async function main(args) {
  const command = args[0];
  if (command === "sync") return runSync();
  if (command === "auto-merge") return runAutoMerge(args.slice(1));
  if (command === "on-merge") return runOnMerge();
  throw new Error("Usage: node scripts/desktop-release-pr.mjs <sync|auto-merge|on-merge> [--ci-verified-sha <sha>]");
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
