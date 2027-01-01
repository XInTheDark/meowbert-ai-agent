import { describe, expect, it } from "vitest";
import { applyTaskProgressUpdate, normalizeTaskProgress, type TaskProgress } from "./task-progress.js";

const current: TaskProgress = {
  goal: "Build the handout",
  status: "Drafted the outline.\n\nWaiting on the style guide.",
  steps: [
    {
      id: "read-the-style-guide",
      title: "Read the style guide",
      status: "done",
      note: "Uses sentence case headings.",
      parentId: null,
      refs: ["docs/style.md"],
      turnMessageId: "msg-1"
    },
    {
      id: "write-the-draft",
      title: "Write the draft",
      status: "active",
      note: "Two sections left.",
      parentId: null,
      refs: [],
      turnMessageId: "msg-1"
    }
  ],
  state: [
    {
      id: "style-rules",
      title: "Style constraints",
      body: "Sentence-case headings and concise code snippets.",
      refs: ["docs/style.md"],
      turnMessageId: "msg-1"
    }
  ],
  milestones: [
    {
      id: "outline-approved",
      title: "Outline drafted",
      summary: "Agreed on 4 sections.",
      refs: [],
      turnMessageId: "msg-1"
    }
  ]
};

describe("applyTaskProgressUpdate", () => {
  it("keeps every field the update leaves null", () => {
    expect(applyTaskProgressUpdate(current, { goal: null, status: "Draft is done.", steps: null })).toEqual({
      ...current,
      status: "Draft is done."
    });
  });

  it("keeps a step's note and refs by title when replacing steps, without clearing state or milestones", () => {
    const next = applyTaskProgressUpdate(current, {
      goal: null,
      status: null,
      steps: [
        { title: "Read the style guide", status: "done", note: null },
        { title: "Write the draft", status: "done", note: null },
        { title: "Proofread", status: "active", note: null }
      ]
    }, { turnMessageId: "msg-2" });
    expect(next?.steps.map((step) => step.note)).toEqual(["Uses sentence case headings.", "Two sections left.", null]);
    expect(next?.steps[0].refs).toEqual(["docs/style.md"]);
    expect(next?.steps[0].turnMessageId).toBe("msg-1");
    expect(next?.steps[1].turnMessageId).toBe("msg-2");
    expect(next?.steps[2].turnMessageId).toBe("msg-2");
    expect(next?.state).toEqual(current.state);
    expect(next?.milestones).toEqual(current.milestones);
  });

  it("upserts and removes living state sections and milestones while preserving original milestone turn anchors", () => {
    const updated = applyTaskProgressUpdate(current, {
      goal: null,
      status: null,
      upsertState: [
        { id: "style-rules", title: "Style constraints", body: "Updated: include light & dark screenshots.", refs: null },
        { id: "findings", title: "Key findings", body: "- Section 3 needs a table.", refs: ["notes/audit.md"] }
      ],
      upsertMilestones: [
        { id: "outline-approved", title: "Outline drafted", summary: "Agreed on 4 sections with examples.", refs: null },
        { id: "draft-ready", title: "First draft complete", summary: "All four sections written.", refs: ["handout.md"] }
      ]
    }, { turnMessageId: "msg-3" });

    expect(updated?.state).toEqual([
      {
        id: "style-rules",
        title: "Style constraints",
        body: "Updated: include light & dark screenshots.",
        refs: ["docs/style.md"],
        turnMessageId: "msg-3"
      },
      {
        id: "findings",
        title: "Key findings",
        body: "- Section 3 needs a table.",
        refs: ["notes/audit.md"],
        turnMessageId: "msg-3"
      }
    ]);
    expect(updated?.milestones).toEqual([
      {
        id: "outline-approved",
        title: "Outline drafted",
        summary: "Agreed on 4 sections with examples.",
        refs: [],
        turnMessageId: "msg-1"
      },
      {
        id: "draft-ready",
        title: "First draft complete",
        summary: "All four sections written.",
        refs: ["handout.md"],
        turnMessageId: "msg-3"
      }
    ]);

    const trimmed = applyTaskProgressUpdate(updated, {
      goal: null,
      status: null,
      removeStateIds: ["style-rules"],
      removeMilestoneIds: ["outline-approved"]
    });
    expect(trimmed?.state.map((section) => section.id)).toEqual(["findings"]);
    expect(trimmed?.milestones.map((item) => item.id)).toEqual(["draft-ready"]);
  });

  it("carries over existing map content when refining the goal, and clears only on explicit reset", () => {
    const refined = applyTaskProgressUpdate(current, {
      goal: "Build and ship the handout",
      status: null
    }, { turnMessageId: "msg-2" });
    expect(refined?.goal).toBe("Build and ship the handout");
    expect(refined?.steps).toHaveLength(2);
    expect(refined?.state).toHaveLength(1);
    expect(refined?.milestones).toHaveLength(1);

    const reset = applyTaskProgressUpdate(current, {
      goal: "Unrelated task",
      status: null,
      steps: [{ title: "Start fresh", status: "active", note: null }],
      reset: true
    });
    expect(reset?.goal).toBe("Unrelated task");
    expect(reset?.status).toBeNull();
    expect(reset?.steps).toHaveLength(1);
    expect(reset?.state).toEqual([]);
    expect(reset?.milestones).toEqual([]);
  });

  it("supports incremental upsertSteps, child parentId nesting, and removeStepIds", () => {
    const withChild = applyTaskProgressUpdate(current, {
      goal: null,
      status: null,
      upsertSteps: [
        {
          id: "write-the-draft",
          title: "Write the draft",
          status: "done",
          note: "Completed all sections with examples.",
          refs: ["handout.md"]
        },
        {
          id: "examples",
          title: "Check code examples",
          status: "active",
          note: "Verifying snippets compile cleanly.",
          parentId: "write-the-draft"
        }
      ]
    });
    expect(withChild?.steps.find((step) => step.id === "write-the-draft")?.status).toBe("done");
    expect(withChild?.steps.find((step) => step.id === "write-the-draft")?.refs).toEqual(["handout.md"]);
    expect(withChild?.steps.find((step) => step.id === "examples")?.parentId).toBe("write-the-draft");

    const afterRemove = applyTaskProgressUpdate(withChild, {
      goal: null,
      status: null,
      removeStepIds: ["write-the-draft"]
    });
    expect(afterRemove?.steps.find((step) => step.id === "write-the-draft")).toBeUndefined();
    expect(afterRemove?.steps.find((step) => step.id === "examples")?.parentId).toBeNull();
  });

  it("normalizes legacy progress payloads cleanly and preserves markdown formatting", () => {
    const legacy = normalizeTaskProgress({
      goal: "Legacy task",
      status: "First paragraph.\n\n- Bullet one\n- Bullet two",
      steps: [{ title: "Step A", status: "done", note: "Line one.\n\nLine two." }]
    });
    expect(legacy?.status).toBe("First paragraph.\n\n- Bullet one\n- Bullet two");
    expect(legacy?.state).toEqual([]);
    expect(legacy?.milestones).toEqual([]);
    expect(legacy?.steps[0]).toEqual({
      id: "step-a",
      title: "Step A",
      status: "done",
      note: "Line one.\n\nLine two.",
      parentId: null,
      refs: [],
      turnMessageId: null
    });
  });
});
