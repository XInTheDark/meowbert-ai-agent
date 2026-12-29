import { describe, expect, it } from "vitest";
import { buildMemoryDirectorySection, renderMemoryDirectory } from "./memory-directory-prompt.js";
import type { RunMemoryDirectory } from "./ports/run-bootstrap.js";

describe("memory-directory-prompt", () => {
  it("omits the section when directory is null or empty", () => {
    expect(buildMemoryDirectorySection(null)).toEqual([]);
    expect(buildMemoryDirectorySection({ workspace: [], project: [] })).toEqual([]);
  });

  it("renders project entries before workspace entries and formats missing summaries cleanly", () => {
    const directory: RunMemoryDirectory = {
      workspace: [
        { path: "diagram.png", summary: null },
        { path: "style-guide.md", summary: "Writing tone and formatting preferences." }
      ],
      project: [
        { path: "billing.md", summary: "Stripe webhook retry rules." }
      ]
    };
    const section = buildMemoryDirectorySection(directory).join("\n");
    expect(section).toContain("### Memory Topic Files");
    expect(section.indexOf("**Project")).toBeLessThan(section.indexOf("**Workspace"));
    expect(section).toContain("- `billing.md` — Stripe webhook retry rules.");
    expect(section).toContain("- `diagram.png`\n");
    expect(section).toContain("- `style-guide.md` — Writing tone and formatting preferences.");
  });

  it("enforces the character budget by dropping workspace entries before project entries", () => {
    const long = "x".repeat(120);
    const directory: RunMemoryDirectory = {
      project: [
        { path: "a.md", summary: long },
        { path: "b.md", summary: long }
      ],
      workspace: [
        { path: "c.md", summary: long }
      ],
      omittedWorkspace: 2
    };
    const rendered = renderMemoryDirectory(directory, 290);
    expect(rendered.project.lines).toHaveLength(2);
    expect(rendered.project.omitted).toBe(0);
    expect(rendered.workspace.lines).toHaveLength(0);
    expect(rendered.workspace.omitted).toBe(3);
  });
});
