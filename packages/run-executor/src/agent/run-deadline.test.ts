import { describe, expect, it } from "vitest";
import { serializeToolOutput } from "../agent-tool-dispatch/state.js";
import type { ToolDispatchState } from "../agent-tool-dispatch/types.js";
import { describeRunDeadline, resolveRunDeadline } from "./run-deadline.js";

const NOW = Date.parse("2026-12-10T12:00:00Z");

function dispatchState(runDeadline: ToolDispatchState["runDeadline"]): ToolDispatchState {
  return { conversationItems: [], runPersistedItems: [], commandStep: 0, runDeadline };
}

describe("run deadline", () => {
  it("plans around whichever of the task limit and the Timed cycle limit ends first", () => {
    const deadline = resolveRunDeadline({
      taskTimeLimitSeconds: 3_600,
      taskDeadlineAt: new Date(NOW + 50 * 60_000).toISOString(),
      cycleTimeoutSeconds: 1_800,
      cycleDeadlineAtMs: NOW + 20 * 60_000
    });
    expect(deadline).toEqual({ deadlineAtMs: NOW + 20 * 60_000, limitSeconds: 1_800 });
  });

  it("has no deadline when the run has no time limit", () => {
    expect(resolveRunDeadline({
      taskTimeLimitSeconds: null, taskDeadlineAt: null, cycleTimeoutSeconds: null, cycleDeadlineAtMs: null
    })).toBeNull();
  });

  it("shows time used and remaining in every tool result", () => {
    const state = dispatchState({ deadlineAtMs: NOW + 18 * 60_000, limitSeconds: 1_800 });
    const output = JSON.parse(serializeToolOutput({ ok: true }, state)) as { context: string };
    expect(output.context).toContain("Time limit:");
    expect(describeRunDeadline(state.runDeadline!, NOW)).toBe("Time limit: 12 / 30 minutes used (18m remaining).");
  });

  it("never reports negative time once the deadline has passed", () => {
    expect(describeRunDeadline({ deadlineAtMs: NOW - 60_000, limitSeconds: 600 }, NOW))
      .toBe("Time limit: 10 / 10 minutes used (0m remaining).");
  });

  it("leaves the time limit out of tool results for runs without one", () => {
    const output = JSON.parse(serializeToolOutput({ ok: true }, dispatchState(null))) as { context: string };
    expect(output.context).not.toContain("Time limit");
  });
});
