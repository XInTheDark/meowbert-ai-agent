import { describe, expect, it } from "vitest";
import type { TaskExecutionJob } from "@meowbert/shared";
import { runRetiredClarifyJobAsMain } from "./retired-clarify-jobs.js";

const baseJob: TaskExecutionJob = {
  taskId: "task-1",
  runId: "run-1",
  workspaceId: "ws-1",
  environmentId: "env-1",
  triggerSource: "web"
};

describe("runRetiredClarifyJobAsMain", () => {
  it("runs a job queued for the retired Clarify stage as the main stage", () => {
    const queued = { ...baseJob, mode: "long_horizon_clarify" } as unknown as TaskExecutionJob;
    expect(runRetiredClarifyJobAsMain(queued)).toEqual({ ...baseJob, mode: "long_horizon_main" });
  });

  it("leaves every other job unchanged", () => {
    const reviewer: TaskExecutionJob = { ...baseJob, mode: "long_horizon_reviewer" };
    expect(runRetiredClarifyJobAsMain(reviewer)).toBe(reviewer);
    expect(runRetiredClarifyJobAsMain(baseJob)).toBe(baseJob);
  });
});
