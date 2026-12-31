import { describe, expect, it } from "vitest";
import type { TaskMessage } from "../lib/types";
import { buildTaskMapState } from "./taskMapState";

function msg(id: string, role: TaskMessage["role"], content_json: Record<string, unknown>): TaskMessage {
  return {
    id,
    role,
    content_json,
    created_at: "2026-12-31T00:00:00.000Z",
    parent_message_id: null,
    edited_from_message_id: null
  };
}

describe("buildTaskMapState", () => {
  it("scopes tool calls to the active map node and preserves turn jump anchors across turns", () => {
    const messages: TaskMessage[] = [
      msg("u1", "user", { text: "Audit pipeline" }),
      msg("p1", "tool", {
        tool: "update_progress",
        progress: {
          goal: "Tenn pipeline",
          status: "Auditing pipeline.",
          steps: [
            { id: "audit", title: "Audit training loop", status: "active", note: "Checking scheduler." }
          ]
        }
      }),
      msg("t1", "tool", { tool: "run_shell", summary: "git log -n 5" }),
      msg("t2", "tool", { tool: "run_shell", summary: "rg scheduler" }),
      msg("a1", "assistant", { text: "Found the warmup reset bug." }),
      msg("u2", "user", { text: "Fix it" }),
      msg("p2", "tool", {
        tool: "update_progress",
        progress: {
          goal: "Tenn pipeline",
          status: "Applying fixes.",
          steps: [
            { id: "audit", title: "Audit training loop", status: "done", note: "Warmup resets on resume." },
            { id: "fix", title: "Fix scheduler resume", status: "active", note: "Patching checkpoint save." },
            { id: "constraints", title: "GPU constraints", status: "note", note: "T4 lacks bf16." }
          ]
        }
      }),
      msg("t3", "tool", { tool: "apply_patch", summary: "Patch scheduler.py" })
    ];

    const state = buildTaskMapState({ messages, isRunning: true });
    expect(state.doneWorkCount).toBe(1);
    expect(state.totalWorkCount).toBe(2);
    expect(state.activeNodeId).toBe("fix");

    const audit = state.flatNodes.find((node) => node.step.id === "audit")!;
    const fix = state.flatNodes.find((node) => node.step.id === "fix")!;
    const note = state.flatNodes.find((node) => node.step.id === "constraints")!;
    expect(audit.scopedCalls.map((call) => call.id)).toEqual(["t1", "t2"]);
    expect(fix.scopedCalls.map((call) => call.id)).toEqual(["t3"]);
    expect(fix.turnNumber).toBe(2);
    expect(fix.jumpMessageId).toBe("u2");
    expect(note.step.status).toBe("note");
  });

  it("nests child nodes under their parent and builds leafNodes for the scrollable rail", () => {
    const state = buildTaskMapState({
      messages: [],
      persistedProgress: {
        goal: "Ship release",
        status: null,
        steps: [
          { id: "fixes", title: "Fixes", status: "active", note: null, parentId: null, refs: [], turnMessageId: null },
          { id: "fix-a", title: "Fix scheduler", status: "done", note: "Done.", parentId: "fixes", refs: [], turnMessageId: null },
          { id: "fix-b", title: "Fix dataloader", status: "active", note: "In progress.", parentId: "fixes", refs: [], turnMessageId: null }
        ]
      }
    });

    expect(state.roots).toHaveLength(1);
    expect(state.roots[0].children.map((child) => child.step.id)).toEqual(["fix-a", "fix-b"]);
    expect(state.leafNodes.map((leaf) => leaf.step.id)).toEqual(["fix-a", "fix-b"]);
    expect(state.doneWorkCount).toBe(1);
    expect(state.totalWorkCount).toBe(2);
  });
});
