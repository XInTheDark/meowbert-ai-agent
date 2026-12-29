import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ensureHistoryRepo, runGit, type HistoryRepo } from "@meowbert/shared/memory-history";
import { extractMemoryFileSummary, readMemoryDirectoryFromRepo } from "./directory.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "meowbert-mem-dir-"));
  tempDirs.push(dir);
  return dir;
}

async function commitFiles(files: Record<string, Buffer | string>): Promise<HistoryRepo> {
  const root = await makeTempDir();
  const gitDir = path.join(root, "repo.git");
  const workTree = path.join(root, "work");
  await fs.mkdir(workTree, { recursive: true });
  const repo: HistoryRepo = { gitDir, workTree };
  await ensureHistoryRepo(repo);
  for (const [relativePath, content] of Object.entries(files)) {
    const target = path.join(workTree, relativePath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content);
  }
  await runGit(repo, ["add", "-A"], { workTree });
  await runGit(repo, ["commit", "-m", "snapshot"], { workTree });
  return repo;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("extractMemoryFileSummary", () => {
  it("prefers frontmatter description when present", () => {
    const text = "---\ntitle: Billing\ndescription: \"Stripe webhook retry rules.\"\n---\n\n# Ignored heading\nBody.";
    expect(extractMemoryFileSummary("billing.md", text)).toBe("Stripe webhook retry rules.");
  });

  it("skips a heading redundant with the filename and returns the opening description", () => {
    const text = "# API Rate Limits\n\nKeep per-tenant bursts below 60 req/min.\n\n## Details\n...";
    expect(extractMemoryFileSummary("api-rate-limits.md", text)).toBe("Keep per-tenant bursts below 60 req/min.");
  });

  it("combines a distinct heading with its opening prose line", () => {
    const text = "# Client Updates\n\nSkip pleasantries and keep updates under 5 bullets.";
    expect(extractMemoryFileSummary("comms.md", text)).toBe("Client Updates — Skip pleasantries and keep updates under 5 bullets.");
  });

  it("returns null for JSON or fenced-code-only openings", () => {
    expect(extractMemoryFileSummary("data.json", "{\n  \"a\": 1\n}")).toBeNull();
    expect(extractMemoryFileSummary("snippet.md", "```bash\necho hi\n```")).toBeNull();
  });
});

describe("readMemoryDirectoryFromRepo", () => {
  it("lists workspace and current-project topic files deterministically while excluding MEMORY.md, actions.json, hidden files, index, and other projects", async () => {
    const repo = await commitFiles({
      "MEMORY.md": "# Workspace Memory\nAlways loaded.",
      "style.md": "Prefer concise bullet points.",
      "clients/acme.md": "# Acme Corp\nEnterprise tier with Friday deploy freeze.",
      "diagram.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]),
      ".hidden.md": "Secret hidden file",
      "index/something.md": "Excluded index entry",
      "projects/proj-a/MEMORY.md": "# Project A\nAlways loaded.",
      "projects/proj-a/actions.json": "[{\"id\":\"1\"}]",
      "projects/proj-a/billing.md": "# Billing\n\nStripe webhooks retry for 3 days.",
      "projects/proj-a/nested/deploy.md": "Run compose:coolify after editing compose files.",
      "projects/proj-a/index/cached.md": "Excluded project index",
      "projects/proj-b/secret.md": "Other project file must not appear."
    });

    const directory = await readMemoryDirectoryFromRepo(repo, "proj-a");
    expect(directory).toEqual({
      workspace: [
        { path: "clients/acme.md", summary: "Acme Corp — Enterprise tier with Friday deploy freeze." },
        { path: "diagram.png", summary: null },
        { path: "style.md", summary: "Prefer concise bullet points." }
      ],
      project: [
        { path: "billing.md", summary: "Stripe webhooks retry for 3 days." },
        { path: "nested/deploy.md", summary: "Run compose:coolify after editing compose files." }
      ]
    });
  });

  it("returns null when only MEMORY.md and excluded files exist", async () => {
    const repo = await commitFiles({
      "MEMORY.md": "Only main file",
      "projects/proj-a/MEMORY.md": "Only project main file",
      "projects/proj-a/actions.json": "[]"
    });
    expect(await readMemoryDirectoryFromRepo(repo, "proj-a")).toBeNull();
  });
});
