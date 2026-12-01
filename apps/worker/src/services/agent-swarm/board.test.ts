import { describe, expect, it } from "vitest";
import type { SwarmBoardChange, SwarmBoardItem } from "@meowbert/run-executor/agent-swarm/board-types";
import { buildBoardMergeNote, buildBoardTurnNote } from "./board-notes.js";
import { planBoardChanges } from "./board-plan.js";

const LEADER = "00000000-0000-4000-8000-000000000000";
const LANE_A = "11111111-1111-4111-8111-111111111111";
const LANE_B = "22222222-2222-4222-8222-222222222222";

function item(overrides: Partial<SwarmBoardItem> & Pick<SwarmBoardItem, "item">): SwarmBoardItem {
  return {
    title: `Item ${overrides.item}`, status: "todo", owner_id: null, owner_kind: null, owner_title: null, owner_active: false,
    detail: null, outputs: null, updated_at: "2026-12-01T00:00:00.000Z", ...overrides
  };
}

function change(overrides: Partial<SwarmBoardChange>): SwarmBoardChange {
  return { item: null, title: null, status: null, owner: null, detail: null, outputs: null, ...overrides };
}

describe("board changes", () => {
  const current = [item({ item: 1, title: "Collect data", status: "doing", owner_id: LANE_A, owner_kind: "lane", detail: "10k rows" })];
  const plan = (changes: SwarmBoardChange[], callerTaskId = LEADER) =>
    planBoardChanges({ current, changes, callerTaskId, knownOwners: new Set([LEADER, LANE_A, LANE_B]) });

  it("numbers new items after the highest one and keeps fields a change leaves null", () => {
    const writes = plan([
      change({ title: "Train adapter" }),
      change({ title: "Evaluate", owner: "me" }),
      change({ item: 1, status: "done", outputs: "data/rows.jsonl, wc -l = 10,012" })
    ]);
    expect(writes).toEqual([
      expect.objectContaining({ item: 2, isNew: true, title: "Train adapter", status: "todo", ownerTaskId: null }),
      expect.objectContaining({ item: 3, isNew: true, title: "Evaluate", ownerTaskId: LEADER }),
      expect.objectContaining({ item: 1, isNew: false, title: "Collect data", status: "done", ownerTaskId: LANE_A,
        detail: "10k rows", outputs: "data/rows.jsonl, wc -l = 10,012" })
    ]);
  });

  it("assigns to a lane of the swarm, to the caller, or to nobody", () => {
    expect(plan([change({ item: 1, owner: LANE_B })])[0].ownerTaskId).toBe(LANE_B);
    expect(plan([change({ item: 1, owner: "me" })], LANE_B)[0].ownerTaskId).toBe(LANE_B);
    expect(plan([change({ item: 1, owner: "none" })])[0].ownerTaskId).toBeNull();
  });

  it("refuses the whole call when any change is invalid", () => {
    expect(() => plan([change({ title: "ok" }), change({ item: 9, status: "done" })])).toThrow("no item #9");
    expect(() => plan([change({ status: "todo" })])).toThrow("needs a title");
    expect(() => plan([change({ item: 1, owner: "33333333-3333-4333-8333-333333333333" })])).toThrow("not a split lane of this swarm");
    expect(() => plan([change({ item: 1, owner: "Lane B" })])).toThrow("not a lane_id");
    expect(() => plan([change({ item: 1, status: "done" }), change({ item: 1, outputs: "x" })])).toThrow("changed twice");
  });

  it("caps the board size", () => {
    const full = Array.from({ length: 100 }, (_, index) => item({ item: index + 1 }));
    expect(() => planBoardChanges({ current: full, changes: [change({ title: "one more" })], callerTaskId: LEADER, knownOwners: new Set([LEADER]) }))
      .toThrow("at most 100 items");
  });
});

describe("board notes for the leader", () => {
  const board = [
    item({ item: 1, title: "Collect data", status: "doing", owner_id: LANE_A, owner_kind: "lane", owner_title: "Data", owner_active: false }),
    item({ item: 2, title: "Train", status: "todo" }),
    item({ item: 3, title: "Report", status: "done", owner_id: LEADER, owner_kind: "leader", owner_title: "Leader", owner_active: true }),
    item({ item: 4, title: "Wait for quota", status: "blocked" })
  ];

  it("asks the leader to settle items a finished lane still holds", () => {
    const note = buildBoardMergeNote({ items: board, mergedLaneIds: [LANE_A], anyLaneActive: true }) ?? "";
    expect(note).toContain("#1 Collect data (doing, lane Data (finished)");
    expect(note).not.toContain("#2 Train");
  });

  it("flags open work nobody is doing once no lane is running", () => {
    const note = buildBoardMergeNote({ items: board, mergedLaneIds: [LANE_B], anyLaneActive: false }) ?? "";
    expect(note).toContain("No lane is running");
    expect(note).toContain("#1 Collect data");
    expect(note).toContain("#2 Train (todo, unassigned)");
    expect(note).not.toContain("#3 Report");
    expect(note).not.toContain("#4 Wait for quota");
  });

  it("stays quiet when every open item has a working owner", () => {
    const busy = [item({ item: 1, status: "doing", owner_id: LANE_A, owner_kind: "lane", owner_active: true })];
    expect(buildBoardMergeNote({ items: busy, mergedLaneIds: [LANE_B], anyLaneActive: false })).toBeNull();
    expect(buildBoardMergeNote({ items: [], mergedLaneIds: [LANE_A], anyLaneActive: false })).toBeNull();
  });

  it("lists only open items at the start of a turn", () => {
    const note = buildBoardTurnNote(board) ?? "";
    expect(note).toContain("#2 Train");
    expect(note).toContain("#4 Wait for quota (blocked");
    expect(note).not.toContain("#3 Report");
    expect(note).toContain("1 done or dropped item not shown");
    expect(buildBoardTurnNote([])).toBeNull();
  });
});
