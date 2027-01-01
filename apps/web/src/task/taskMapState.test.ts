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
  it("separates ongoing work, living task state, and milestones while scoping tool calls and turn anchors", () => {
    const messages: TaskMessage[] = [
      msg("u1", "user", { text: "Audit pipeline" }),
      msg("p1", "tool", {
        tool: "update_progress",
        progress: {
          goal: "Training pipeline",
          status: "Auditing pipeline.",
          steps: [
            { id: "audit", title: "Audit training loop", status: "active", note: "Checking scheduler." }
          ],
          state: [
            { id: "root-cause", title: "Root cause", body: "Investigating LR warmup." }
          ],
          milestones: []
        }
      }),
      msg("t1", "tool", { tool: "run_shell", summary: "git log -n 5" }),
      msg("t2", "tool", { tool: "run_shell", summary: "rg scheduler" }),
      msg("a1", "assistant", { text: "Found the warmup reset bug." }),
      msg("u2", "user", { text: "Fix it" }),
      msg("p2", "tool", {
        tool: "update_progress",
        progress: {
          goal: "Training pipeline",
          status: "Applying scheduler fix.",
          steps: [
            { id: "audit", title: "Audit training loop", status: "done", note: "Warmup resets on resume." },
            { id: "fix", title: "Fix scheduler resume", status: "active", note: "Patching checkpoint save." },
            { id: "verify", title: "Run resume regression test", status: "pending", note: null },
            { id: "constraints", title: "GPU constraints", status: "note", note: "T4 lacks bf16." }
          ],
          state: [
            { id: "root-cause", title: "Root cause", body: "Cosine warmup resets to step 0 on resume.", refs: ["training/scheduler.py"] }
          ],
          milestones: [
            { id: "audit-done", title: "Isolated warmup reset bug", summary: "Confirmed across 3 checkpoints.", refs: [] }
          ]
        }
      }),
      msg("t3", "tool", { tool: "apply_patch", summary: "Patch scheduler.py" })
    ];

    const state = buildTaskMapState({ messages, isRunning: true });
    expect(state.doneWorkCount).toBe(1);
    expect(state.totalWorkCount).toBe(3);
    expect(state.activeNodeId).toBe("fix");
    expect(state.ongoingNodes.map((node) => node.step.id)).toEqual(["fix", "verify"]);
    expect(state.completedNodes.map((node) => node.step.id)).toEqual(["audit"]);

    const audit = state.flatNodes.find((node) => node.step.id === "audit")!;
    const fix = state.flatNodes.find((node) => node.step.id === "fix")!;
    expect(audit.scopedCalls.map((call) => call.id)).toEqual(["t1", "t2"]);
    expect(fix.scopedCalls.map((call) => call.id)).toEqual(["t3"]);
    expect(fix.turnNumber).toBe(2);
    expect(fix.jumpMessageId).toBe("u2");

    // First-class state sections + legacy status="note" nodes appear together in stateSections.
    expect(state.stateSections.map((item) => item.section.id)).toEqual(["root-cause", "constraints"]);
    expect(state.stateSections[0].turnNumber).toBe(2);
    expect(state.milestones.map((item) => item.milestone.id)).toEqual(["audit-done"]);
    expect(state.milestones[0].turnNumber).toBe(2);
  });

  it("nests child nodes under their parent and orders active ongoing groups ahead of pending ones", () => {
    const state = buildTaskMapState({
      messages: [],
      persistedProgress: {
        goal: "Ship release",
        status: null,
        steps: [
          { id: "docs", title: "Update docs", status: "pending", note: null, parentId: null, refs: [], turnMessageId: null },
          { id: "fixes", title: "Fixes", status: "active", note: null, parentId: null, refs: [], turnMessageId: null },
          { id: "fix-a", title: "Fix scheduler", status: "done", note: "Done.", parentId: "fixes", refs: [], turnMessageId: null },
          { id: "fix-b", title: "Fix dataloader", status: "active", note: "In progress.", parentId: "fixes", refs: [], turnMessageId: null }
        ],
        state: [],
        milestones: []
      }
    });

    expect(state.ongoingNodes.map((node) => node.step.id)).toEqual(["fixes", "docs"]);
    expect(state.ongoingNodes[0].children.map((child) => child.step.id)).toEqual(["fix-a", "fix-b"]);
    expect(state.doneWorkCount).toBe(1);
    expect(state.totalWorkCount).toBe(3);
  });
});
