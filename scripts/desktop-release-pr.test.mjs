import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  DEFAULT_DESKTOP_RELEASE_PR_CONFIG,
  MANAGED_SECTION_END,
  MANAGED_SECTION_START,
  computeNextDesktopVersion,
  evaluateAutoMergeEligibility,
  isDesktopBundledPath,
  isDesktopVersionBumpCommit,
  loadDesktopReleasePrConfig,
  mergePrBodyWithManagedSection,
  normalizeDesktopReleasePrConfig,
  parseReleasePrMetadata,
  readHostSkillNames,
  renderManagedPrSection,
  renderReleasePrTitle,
  selectReleaseCommits
} from "./desktop-release-pr-lib.mjs";
import { findLatestMergedDesktopTag, readCommitsSinceTag } from "./desktop-release-pr.mjs";

const execFileAsync = promisify(execFile);

async function runGit(cwd, args) {
  return execFileAsync("git", args, { cwd });
}

test("computes next desktop version within same UTC month, across month/year rollovers, and avoids tag collisions", () => {
  const dec = new Date("2026-12-20T12:00:00Z");
  assert.equal(computeNextDesktopVersion("2026.12.9", ["desktop-v2026.12.9"], dec), "2026.12.10");
  assert.equal(computeNextDesktopVersion("2026.12.9", ["desktop-v2026.12.9", "desktop-v2026.12.10"], dec), "2026.12.11");
  assert.equal(computeNextDesktopVersion("2026.11.8", ["desktop-v2026.11.8"], dec), "2026.12.1");

  const jan = new Date("2027-01-01T00:05:00Z");
  assert.equal(computeNextDesktopVersion("2026.12.9", ["desktop-v2026.12.9"], jan), "2027.1.1");

  // If version is already ahead of UTC clock, keep incrementing monotonically.
  const earlier = new Date("2026-11-15T00:00:00Z");
  assert.equal(computeNextDesktopVersion("2026.12.9", ["desktop-v2026.12.9"], earlier), "2026.12.10");
});

test("matches desktop-bundled paths accurately and ignores tests, docs, and server-only files", () => {
  const config = normalizeDesktopReleasePrConfig(DEFAULT_DESKTOP_RELEASE_PR_CONFIG);
  const hostSkills = new Set(["humanize", "host-browser"]);

  assert.equal(isDesktopBundledPath("apps/web/src/App.tsx", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("apps/desktop/src/main/index.ts", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("packages/shared/src/run-api.ts", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("packages/run-executor/src/agent/index.ts", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("prompt-texts/BASE.md", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("skills/humanize/SKILL.md", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("skills/sandbox-only/skill.json", config, hostSkills), true);
  assert.equal(isDesktopBundledPath("skills/sandbox-only/SKILL.md", config, hostSkills), false);
  assert.equal(isDesktopBundledPath("apps/api/src/routes/tasks.ts", config, hostSkills), false);
  assert.equal(isDesktopBundledPath("apps/worker/src/index.ts", config, hostSkills), false);
  assert.equal(isDesktopBundledPath("apps/web/src/App.test.tsx", config, hostSkills), false);
  assert.equal(isDesktopBundledPath("apps/desktop/README.md", config, hostSkills), false);
  assert.equal(isDesktopBundledPath("package-lock.json", config, hostSkills), false);

  const lockWatched = normalizeDesktopReleasePrConfig({ ...config, watchRootLockfile: true });
  assert.equal(isDesktopBundledPath("package-lock.json", lockWatched, hostSkills), true);
});

test("filters version bump commits and flags run-api protocol changes", () => {
  const config = normalizeDesktopReleasePrConfig(DEFAULT_DESKTOP_RELEASE_PR_CONFIG);
  const hostSkills = new Set(["humanize"]);
  const commits = [
    {
      sha: "aaaa1111",
      committedAt: "2026-12-20T10:00:00Z",
      subject: "chore(desktop): bump version to 2026.12.9",
      files: ["apps/desktop/package.json", "package-lock.json"]
    },
    {
      sha: "bbbb2222",
      committedAt: "2026-12-20T11:00:00Z",
      subject: "fix(api): adjust worker retry",
      files: ["apps/api/src/index.ts"]
    },
    {
      sha: "cccc3333",
      committedAt: "2026-12-20T12:00:00Z",
      subject: "feat(web): update composer",
      files: ["apps/web/src/Composer.tsx", "packages/shared/src/run-api.ts"]
    }
  ];

  assert.equal(isDesktopVersionBumpCommit(commits[0]), true);
  assert.equal(isDesktopVersionBumpCommit(commits[2]), false);

  const selection = selectReleaseCommits(commits, config, hostSkills);
  assert.equal(selection.commits.length, 1);
  assert.equal(selection.commits[0].sha, "cccc3333");
  assert.deepEqual(selection.areas, ["shared", "web"]);
  assert.equal(selection.touchesRunApiProtocol, true);
});

test("evaluates 48-hour auto-merge eligibility with timer modes, holds, draft status, and CI gates", () => {
  const config = normalizeDesktopReleasePrConfig(DEFAULT_DESKTOP_RELEASE_PR_CONFIG);
  const pr = {
    createdAt: "2026-12-18T10:00:00Z",
    isDraft: false,
    labels: []
  };

  const beforeDeadline = evaluateAutoMergeEligibility({
    pr, config, now: new Date("2026-12-20T09:59:59Z"), ciStatus: "passing"
  });
  assert.equal(beforeDeadline.eligible, false);
  assert.equal(beforeDeadline.reason, "waiting_timer");
  assert.equal(beforeDeadline.eligibleAt, "2026-12-20T10:00:00.000Z");

  const atDeadline = evaluateAutoMergeEligibility({
    pr, config, now: new Date("2026-12-20T10:00:00Z"), ciStatus: "passing"
  });
  assert.equal(atDeadline.eligible, true);
  assert.equal(atDeadline.reason, "ready");

  const draftPaused = evaluateAutoMergeEligibility({
    pr: { ...pr, isDraft: true }, config, now: new Date("2026-12-21T10:00:00Z"), ciStatus: "passing"
  });
  assert.equal(draftPaused.eligible, false);
  assert.equal(draftPaused.reason, "paused_draft");

  const labelPaused = evaluateAutoMergeEligibility({
    pr: { ...pr, labels: ["HOLD"] }, config, now: new Date("2026-12-21T10:00:00Z"), ciStatus: "passing"
  });
  assert.equal(labelPaused.eligible, false);
  assert.equal(labelPaused.reason, "paused_label");

  const ciPending = evaluateAutoMergeEligibility({
    pr, config, now: new Date("2026-12-21T10:00:00Z"), ciStatus: "pending"
  });
  assert.equal(ciPending.eligible, false);
  assert.equal(ciPending.reason, "ci_pending");

  const ciMissing = evaluateAutoMergeEligibility({
    pr, config, now: new Date("2026-12-21T10:00:00Z"), ciStatus: "missing"
  });
  assert.equal(ciMissing.eligible, false);
  assert.equal(ciMissing.reason, "ci_missing");

  const slidingConfig = normalizeDesktopReleasePrConfig({
    ...config,
    autoMerge: { ...config.autoMerge, timerResetMode: "last_commit" }
  });
  const slidingWaiting = evaluateAutoMergeEligibility({
    pr,
    config: slidingConfig,
    now: new Date("2026-12-20T12:00:00Z"),
    lastRelevantCommitAt: "2026-12-19T12:00:00Z",
    ciStatus: "passing"
  });
  assert.equal(slidingWaiting.eligible, false);
  assert.equal(slidingWaiting.reason, "waiting_timer");
  assert.equal(slidingWaiting.eligibleAt, "2026-12-21T12:00:00.000Z");
});

test("preserves human-written PR notes outside managed markers and round-trips metadata", () => {
  const config = normalizeDesktopReleasePrConfig(DEFAULT_DESKTOP_RELEASE_PR_CONFIG);
  const eligibility = evaluateAutoMergeEligibility({
    pr: { createdAt: "2026-12-20T10:00:00Z", isDraft: false, labels: [] },
    config,
    now: new Date("2026-12-20T11:00:00Z"),
    ciStatus: "passing"
  });
  const managed = renderManagedPrSection({
    version: "2026.12.10",
    tag: "desktop-v2026.12.10",
    baseTag: "desktop-v2026.12.9",
    baseSha: "1234567890abcdef",
    repository: "XInTheDark/meowbert-ai-agent",
    commits: [{ sha: "1234567890abcdef", subject: "feat(web): add feature", areas: ["web"] }],
    areas: ["web"],
    touchesRunApiProtocol: false,
    config,
    eligibility
  });
  assert.equal(renderReleasePrTitle("2026.12.10"), "chore(desktop): release 2026.12.10");

  const existingWithHumanNotes = [
    "### Release Highlights",
    "Manual note that must survive live updates.",
    "",
    MANAGED_SECTION_START,
    "old generated content",
    MANAGED_SECTION_END,
    "",
    "Footer note"
  ].join("\n");

  const merged = mergePrBodyWithManagedSection(existingWithHumanNotes, managed);
  assert.match(merged, /Manual note that must survive live updates\./);
  assert.match(merged, /Footer note/);
  assert.doesNotMatch(merged, /old generated content/);
  assert.deepEqual(parseReleasePrMetadata(merged), {
    version: "2026.12.10",
    tag: "desktop-v2026.12.10",
    baseTag: "desktop-v2026.12.9",
    baseSha: "1234567890abcdef"
  });
});

test("loads repository config and host skills, and inspects git commits since latest desktop tag", async (context) => {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const repoConfig = await loadDesktopReleasePrConfig(repoRoot);
  assert.equal(repoConfig.autoMerge.afterHours, 48);
  assert.equal(repoConfig.prBranch, "release/desktop");

  const hostSkills = await readHostSkillNames(repoRoot);
  assert.equal(hostSkills.has("humanize"), true);

  const fixtureDir = await mkdtemp(path.join(os.tmpdir(), "meowbert-release-pr-git-"));
  context.after(() => rm(fixtureDir, { recursive: true, force: true }));
  await mkdir(path.join(fixtureDir, "apps/web/src"), { recursive: true });
  await mkdir(path.join(fixtureDir, "apps/api/src"), { recursive: true });
  await writeFile(path.join(fixtureDir, "apps/web/src/App.tsx"), "export const v = 1;\n");
  await runGit(fixtureDir, ["init", "-q"]);
  await runGit(fixtureDir, ["config", "user.name", "Test"]);
  await runGit(fixtureDir, ["config", "user.email", "test@example.com"]);
  await runGit(fixtureDir, ["add", "."]);
  await runGit(fixtureDir, ["commit", "-q", "-m", "initial"]);
  await runGit(fixtureDir, ["tag", "-a", "desktop-v2026.12.9", "-m", "v2026.12.9"]);

  await writeFile(path.join(fixtureDir, "apps/api/src/server.ts"), "export const s = 1;\n");
  await runGit(fixtureDir, ["add", "."]);
  await runGit(fixtureDir, ["commit", "-q", "-m", "chore(api): server only"]);

  await writeFile(path.join(fixtureDir, "apps/web/src/App.tsx"), "export const v = 2;\n");
  await runGit(fixtureDir, ["add", "."]);
  await runGit(fixtureDir, ["commit", "-q", "-m", "feat(web): new ui"]);

  const latest = await findLatestMergedDesktopTag("HEAD", fixtureDir);
  assert.equal(latest?.tag, "desktop-v2026.12.9");

  const commits = await readCommitsSinceTag(latest.tag, "HEAD", fixtureDir);
  const selection = selectReleaseCommits(commits, repoConfig, new Set());
  assert.equal(selection.commits.length, 1);
  assert.equal(selection.commits[0].subject, "feat(web): new ui");
  assert.deepEqual(selection.areas, ["web"]);
});
