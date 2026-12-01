import { describe, expect, it } from "vitest";
import { buildThreadHint, tailUtf8Lines } from "./prompts.js";

const index = [{ path: "other.md", size: 20, updatedAt: "2026-09-04T00:00:00Z" }];

describe("Context Management V2 continuity hints", () => {
  it("includes a short checkpoint whole, under the path the agent should write to", () => {
    const hint = buildThreadHint({ continuity: "Next: ship it", index });
    expect(hint).toContain("continuity.md:\nNext: ship it");
    expect(hint).not.toContain("notes/continuity.md");
    expect(hint).not.toContain("[truncated");
  });

  it("includes a checkpoint up to the write limit whole", () => {
    const checkpoint = `start\n${"x".repeat(39_000)}\nend`;
    const hint = buildThreadHint({ continuity: checkpoint, index }) ?? "";
    expect(hint).toContain(checkpoint);
    expect(hint).toContain("other.md");
  });

  it("shows the newest end of an oversized legacy checkpoint, never its stale start", () => {
    const stale = "STALE PLAN\n".repeat(4_000);
    const current = "CURRENT STATE: second Colab account is available\n";
    const hint = buildThreadHint({ continuity: `${stale}${"é".repeat(25_000)}\n${current}`, index }) ?? "";
    expect(hint).toContain(current.trim());
    expect(hint).not.toContain("STALE PLAN");
    expect(hint).toContain("over its 40 KB limit");
    expect(hint).toContain("other.md");
    expect(Buffer.byteLength(hint, "utf8")).toBeLessThanOrEqual(44_500);
  });

  it("is empty without notes", () => {
    expect(buildThreadHint({ continuity: null, index: [] })).toBeNull();
  });
});

describe("tailUtf8Lines", () => {
  it("starts the tail at a line boundary when one is near the cut", () => {
    expect(tailUtf8Lines(`${"a".repeat(100)}\nkept line\nlast line`, 25)).toBe("kept line\nlast line");
  });

  it("keeps a very long first line from the cut instead of dropping it whole", () => {
    const tail = tailUtf8Lines(`${"x".repeat(20_000)}\nend`, 10_000);
    expect(tail.length).toBe(10_000);
    expect(tail.endsWith("\nend")).toBe(true);
  });
});
