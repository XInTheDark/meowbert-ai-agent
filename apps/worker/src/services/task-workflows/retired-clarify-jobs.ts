import type { TaskExecutionJob } from "@meowbert/shared";

// Long Horizon tasks no longer have a Clarify stage. A job queued before that change still names
// it; migration 187 moved those tasks to the working phase, so run the job as the main stage.
export function runRetiredClarifyJobAsMain(job: TaskExecutionJob): TaskExecutionJob {
  return (job.mode as string | undefined) === "long_horizon_clarify" ? { ...job, mode: "long_horizon_main" } : job;
}
