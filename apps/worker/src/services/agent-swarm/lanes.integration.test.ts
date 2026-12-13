import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { normalizeAgentSwarmSettings, type AgentSwarmSettings, type TaskExecutionJob } from "@meowbert/shared";

// Supply a disposable PostgreSQL database with every migration applied.
const databaseUrl = process.env.TEST_SWARM_DATABASE_URL;

vi.mock("../../lib/db.js", async () => {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString: process.env.TEST_SWARM_DATABASE_URL ?? "postgres://127.0.0.1:1/none", max: 4 });
  return {
    pool,
    query: (text: string, params: unknown[] = []) => pool.query(text, params),
    withTransaction: async <T>(fn: (client: import("pg").PoolClient) => Promise<T>): Promise<T> => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(client);
        await client.query("COMMIT");
        return result;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    }
  };
});
vi.mock("../../lib/queue.js", () => ({ taskQueue: { add: vi.fn(), getJob: vi.fn() } }));
vi.mock("../runtime/events.js", () => ({ emitTaskEvent: vi.fn() }));

const { pool } = await import("../../lib/db.js");
const { createCheckLane, createForkedLanes } = await import("./lane-creation.js");
const { finishLaneRun } = await import("./lane-completion.js");
const { parkSwarmRun } = await import("./park.js");
const { appendSwarmMergeMessage } = await import("./merge-message.js");
const { insertSwarmNote } = await import("./notes-store.js");
const { appendSwarmNotes } = await import("./notes-delivery.js");
const { recoverSwarmsOnce } = await import("./recovery.js");
const { loadSwarmRunContext } = await import("./config.js");
const { loadLane } = await import("./lane-store.js");
const { prepareLaneRun } = await import("./lane-setup.js");
const { createDbContextStore } = await import("../context-management-v2/db-store.js");
const { loadAutoCheckFiles, loadBranchUserMessages } = await import("./check.js");
const { resumeLane, steerLane, stopLane } = await import("./lane-control.js");
const { appendLaneInbox } = await import("./lane-inbox.js");
const { listDormantLanesInTx } = await import("./dormancy.js");
const { addResumeShareInTx } = await import("./budget-shares.js");
const { chargeSwarmStep } = await import("./budget.js");

type SwarmRunContext = NonNullable<Awaited<ReturnType<typeof loadSwarmRunContext>>>;

describe.skipIf(!databaseUrl)("Agent Swarm lanes in PostgreSQL", () => {
  const workspaceId = randomUUID();
  const environmentId = randomUUID();

  async function createSwarm(
    advanced: Partial<AgentSwarmSettings["advanced"]> = {},
    budget: { tokenBudget: number } | null = null
  ): Promise<SwarmRunContext> {
    const taskId = randomUUID();
    const settings = normalizeAgentSwarmSettings({ leaderAgentId: "leader", advanced, budgetsEnabled: budget !== null, tokenBudget: budget?.tokenBudget });
    await pool.query(
      `INSERT INTO tasks (id, workspace_id, environment_id, title, status, task_root_path, workflow_type)
       VALUES ($1, $2, $3, 'Swarm', 'running', $4, 'agent_swarm')`,
      [taskId, workspaceId, environmentId, `tasks/${taskId}`]
    );
    await pool.query(
      "INSERT INTO task_swarms (task_id, config_json, token_budget, reserve_tokens) VALUES ($1, $2::jsonb, $3, $4)",
      [taskId, JSON.stringify(settings), settings.tokenBudget,
        settings.tokenBudget === null ? 0 : Math.ceil(settings.tokenBudget * settings.advanced.budgetReservePercent / 100)]
    );
    return (await loadSwarmRunContext({ id: taskId, workflow_type: "agent_swarm", workflow_parent_task_id: null, workflow_internal_role: null }))!;
  }

  async function laneContext(laneTaskId: string): Promise<SwarmRunContext> {
    const task = (await pool.query("SELECT id, workflow_type, workflow_parent_task_id, workflow_internal_role FROM tasks WHERE id = $1", [laneTaskId])).rows[0];
    return (await loadSwarmRunContext(task))!;
  }

  async function startRun(taskId: string, mode: TaskExecutionJob["mode"]): Promise<TaskExecutionJob> {
    const runId = randomUUID();
    await pool.query(
      "INSERT INTO task_runs (id, task_id, attempt_no, run_kind) SELECT $1, $2, COALESCE(MAX(attempt_no), 0) + 1, $3 FROM task_runs WHERE task_id = $2",
      [runId, taskId, mode]
    );
    return { taskId, runId, workspaceId, environmentId, triggerSource: "web", mode };
  }

  const seedCapabilities = {
    runtime: { model: "test-model", payload: {}, provider: { kind: "platform" as const, baseUrl: "http://provider" } },
    runToolOptions: { webSearch: false, memorySearch: false, scheduleTask: false, subtasks: false, computerUse: false, enabledSkills: [], enabledSources: [] },
    loadedToolGroups: [],
    spinePath: null
  };

  async function split(
    swarm: SwarmRunContext,
    parentTaskId: string,
    titles: string[],
    kind: "split" | "diverge" = "split",
    weights: number[] = titles.map(() => 1)
  ) {
    return createForkedLanes({
      swarm,
      parentTaskId,
      kind,
      seed: {
        envelope: { baseVersion: "test", baseFrames: [], deltas: [] },
        tools: { response: [], codeMode: [] },
        items: [{ role: "user", content: "Find the programs." }],
        capabilities: seedCapabilities
      },
      crossModelSeed: null,
      isCrossModel: () => false,
      lanes: titles.map((title, index) => ({ label: String.fromCharCode(65 + index), title, direction: null, weight: weights[index], modelRoute: null })),
      envRoot: "/env",
      buildForkOutput: (lane) => ({ brief: lane.title, item: { type: "function_call_output", call_id: "call_split", output: lane.title } })
    });
  }

  // Ends the lane's open run as if it submitted.
  async function submit(laneTaskId: string, status: "done" | "failed" = "done", summary = "Found it.", maxRunningLanes = 32) {
    const lane = (await loadLane(pool, laneTaskId))!;
    const run = (await pool.query<{ id: string }>("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [laneTaskId])).rows[0];
    return finishLaneRun({
      lane,
      runId: run.id,
      status,
      result: { summary, decisions: null, findings: null, files: [] },
      maxRunningLanes
    });
  }

  function executionFor(job: TaskExecutionJob) {
    return {
      job,
      prepared: { control: { context: { recordItems: async () => {} } } },
      state: {
        currentLeafMessageId: null,
        contextManagement: { version: "v2" as const, taskId: job.taskId, windowId: "window-1", contextNodeId: "node-1" },
        dispatchState: { conversationItems: [] as Array<{ role: string; content: string }>, runPersistedItems: [] }
      }
    } as never as Parameters<typeof appendSwarmMergeMessage>[0] & { state: { dispatchState: { conversationItems: Array<{ role: string; content: string }> } } };
  }

  async function userMessage(taskId: string, text: string) {
    await pool.query("INSERT INTO task_messages (task_id, role, content_json) VALUES ($1, 'user', $2::jsonb)", [taskId, JSON.stringify({ text })]);
  }

  async function laneStatuses(parentTaskId: string): Promise<string[]> {
    const rows = await pool.query<{ status: string }>(
      "SELECT status FROM task_swarm_lanes WHERE parent_task_id = $1 ORDER BY created_at, task_id", [parentTaskId]);
    return rows.rows.map((row) => row.status);
  }

  async function withClient<T>(fn: (client: import("pg").PoolClient) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  }

  async function pendingRuns(taskId: string): Promise<number> {
    const rows = await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [taskId]);
    return rows.rowCount ?? 0;
  }

  beforeAll(async () => {
    await pool.query("INSERT INTO workspaces (id, name, slug) VALUES ($1, 'Swarm tests', $2)", [workspaceId, `swarm-${workspaceId}`]);
    await pool.query("INSERT INTO environments (id, workspace_id, name, root_path) VALUES ($1, $2, 'Swarm', '/env')", [environmentId, workspaceId]);
  });

  afterAll(async () => {
    await pool.query("DELETE FROM task_swarms WHERE task_id IN (SELECT id FROM tasks WHERE workspace_id = $1)", [workspaceId]);
    await pool.query("DELETE FROM tasks WHERE workspace_id = $1", [workspaceId]);
    await pool.query("DELETE FROM environments WHERE id = $1", [environmentId]);
    await pool.query("DELETE FROM workspaces WHERE id = $1", [workspaceId]);
    await pool.end();
  });

  it("parks the parent, starts lanes within the running cap, and wakes the parent once when the last lane ends", async () => {
    const swarm = await createSwarm({ maxRunningLanes: 2 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const lanes = await split(swarm, swarm.swarmTaskId, ["EU", "PT2030", "Regional"]);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["running", "running", "queued"]);

    expect(await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 2, reason: "lanes", laneIds: null }))
      .toEqual({ wokeImmediately: false });
    const leaderRun = (await pool.query("SELECT exit_reason, ended_at FROM task_runs WHERE id = $1", [leaderJob.runId])).rows[0];
    expect(leaderRun.exit_reason).toBe("swarm_wait");
    expect(leaderRun.ended_at).not.toBeNull();

    await submit(lanes[0].taskId);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["done", "running", "running"]);
    await submit(lanes[1].taskId, "failed", "Provider kept failing.");
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(0);

    const last = await submit(lanes[2].taskId);
    expect(last.parentWoken).toBe(true);
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
    expect((await pool.query("SELECT 1 FROM task_swarm_parks WHERE task_id = $1", [swarm.swarmTaskId])).rowCount).toBe(0);

    await recoverSwarmsOnce();
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
  });

  it("wakes a parent waiting on named lanes once those end, while its other lanes keep running", async () => {
    const swarm = await createSwarm();
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [named, other] = await split(swarm, swarm.swarmTaskId, ["Named", "Other"]);

    expect(await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 32, reason: "resume", laneIds: [named.taskId] }))
      .toEqual({ wokeImmediately: false });
    const woken = await submit(named.taskId);
    expect(woken.parentWoken).toBe(true);
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["done", "running"]);
    expect(other.taskId).not.toBe(named.taskId);
  });

  it("delivers each finished lane's result to its parent exactly once", async () => {
    const swarm = await createSwarm();
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const lanes = await split(swarm, swarm.swarmTaskId, ["EU", "PT2030"]);
    await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 32, reason: "lanes", laneIds: null });
    await submit(lanes[0].taskId, "done", "Nine EU programs.");
    await submit(lanes[1].taskId, "done", "Four national programs.");

    const resumed = (await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [swarm.swarmTaskId])).rows[0];
    const execution = executionFor({ ...leaderJob, runId: resumed.id });
    await appendSwarmMergeMessage(execution, swarm);
    await appendSwarmMergeMessage(execution, swarm);

    const items = execution.state.dispatchState.conversationItems;
    expect(items).toHaveLength(1);
    expect(items[0].content).toContain("Nine EU programs.");
    expect(items[0].content).toContain("Four national programs.");
  });

  it("queues ready nested parents until a running slot is free", async () => {
    const swarm = await createSwarm({ maxRunningLanes: 1, maxDepth: 3 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [a, b] = await split(swarm, swarm.swarmTaskId, ["A", "B"]);
    await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 1, reason: "lanes", laneIds: null });
    const parkLane = async (taskId: string) => {
      const run = (await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [taskId])).rows[0];
      await parkSwarmRun({ job: { ...leaderJob, taskId, runId: run.id, mode: "agent_swarm_lane" },
        swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 1, reason: "lanes", laneIds: null });
    };
    const [c] = await split(await laneContext(a.taskId), a.taskId, ["C"]);
    await parkLane(a.taskId);
    const [d] = await split(await laneContext(b.taskId), b.taskId, ["D"]);
    await parkLane(b.taskId);

    await submit(c.taskId, "done", "C finished", 1);
    expect((await loadLane(pool, a.taskId))?.status).toBe("queued");
    expect((await loadLane(pool, d.taskId))?.status).toBe("running");
    expect(await pendingRuns(a.taskId)).toBe(0);
    await recoverSwarmsOnce();
    expect(await pendingRuns(a.taskId)).toBe(0);

    await submit(d.taskId, "done", "D finished", 1);
    expect(await pendingRuns(a.taskId)).toBe(1);
    expect((await pool.query("SELECT 1 FROM task_swarm_parks WHERE task_id = $1", [a.taskId])).rowCount).toBe(0);
    const running = await pool.query("SELECT task_id FROM task_swarm_lanes WHERE swarm_task_id = $1 AND status = 'running'", [swarm.swarmTaskId]);
    expect(running.rows).toHaveLength(1);
  });

  it.each(["done", "failed"] as const)("refuses to restore a %s lane's share already allocated to another lane", async (status) => {
    const swarm = await createSwarm({ budgetReservePercent: 15, dormantLaneTurns: 3 }, { tokenBudget: 1_000_000 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [a] = await split(swarm, swarm.swarmTaskId, ["A"]);
    await submit(a.taskId, status);
    await appendSwarmMergeMessage(executionFor(leaderJob), swarm);
    const [b] = await split(swarm, swarm.swarmTaskId, ["B"]);
    await expect(resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: a.taskId, message: "Continue" }))
      .rejects.toThrow(/0 tokens left to give/);
    expect((await loadLane(pool, a.taskId))?.status).toBe(status);
    expect(await pendingRuns(a.taskId)).toBe(0);
    expect((await pool.query("SELECT 1 FROM task_swarm_lane_inbox WHERE lane_task_id = $1 AND kind = 'resume'", [a.taskId])).rowCount).toBe(0);

    await submit(b.taskId);
    await expect(resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: a.taskId, message: "Continue", extraTokens: 1 }))
      .rejects.toThrow(/850,000 tokens left to give/);
    await resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: a.taskId, message: "Continue" });
    expect((await loadLane(pool, a.taskId))?.status).toBe("running");
  });

  it("finalizes a cancelled parked leader and removes its park without restarting it", async () => {
    const swarm = await createSwarm();
    const job = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["A"]);
    await parkSwarmRun({ job, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 1, reason: "lanes", laneIds: null });
    await pool.query("UPDATE tasks SET cancellation_requested = true WHERE id = $1", [swarm.swarmTaskId]);
    await submit(lane.taskId);
    await recoverSwarmsOnce();
    await recoverSwarmsOnce();
    const task = (await pool.query("SELECT status, cancellation_requested, completed_at FROM tasks WHERE id = $1", [swarm.swarmTaskId])).rows[0];
    expect(task.status).toBe("cancelled");
    expect(task.cancellation_requested).toBe(true);
    expect(task.completed_at).not.toBeNull();
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(0);
    expect((await pool.query("SELECT 1 FROM task_swarm_parks WHERE task_id = $1", [swarm.swarmTaskId])).rowCount).toBe(0);
  });

  it("wakes a parent straight away when its lanes finished before it parked", async () => {
    const swarm = await createSwarm();
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["Only lane"]);
    await submit(lane.taskId);

    expect(await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 32, reason: "lanes", laneIds: null }))
      .toEqual({ wokeImmediately: true });
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
  });

  it("rejects a split that would exceed the fan-out cap", async () => {
    const swarm = await createSwarm({ maxLanesPerParent: 2 });
    await split(swarm, swarm.swarmTaskId, ["A", "B"]);
    await expect(split(swarm, swarm.swarmTaskId, ["C"])).rejects.toThrow(/at most 2 lanes/);
  });

  it("gives a lane notes from its siblings and ancestors, never its own or another branch's", async () => {
    const swarm = await createSwarm();
    await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [eu, national] = await split(swarm, swarm.swarmTaskId, ["EU", "National"]);
    const euContext = await laneContext(eu.taskId);
    const [eic, life] = await split(euContext, eu.taskId, ["EIC", "LIFE"]);
    const nationalContext = await laneContext(national.taskId);
    const [regional] = await split(nationalContext, national.taskId, ["Regional"]);

    const note = (author: string, scope: string, content: string) => insertSwarmNote({
      swarmTaskId: swarm.swarmTaskId, authorTaskId: author, scopeParentTaskId: scope, kind: "shared", content
    });
    await note(eu.taskId, swarm.swarmTaskId, "SME status fails above 25% corporate ownership.");
    await note(life.taskId, eu.taskId, "LIFE closes in March.");
    await note(eic.taskId, eu.taskId, "EIC's own note.");
    await note(regional.taskId, national.taskId, "Lisbon fund is paused.");

    const eicContext = await laneContext(eic.taskId);
    const eicJob = await startRun(eic.taskId, "agent_swarm_lane");
    const execution = executionFor(eicJob);
    await appendSwarmNotes(execution, eicContext);
    await appendSwarmNotes(execution, eicContext);

    const items = execution.state.dispatchState.conversationItems;
    expect(items).toHaveLength(1);
    expect(items[0].content).toContain("SME status fails");
    expect(items[0].content).toContain("LIFE closes in March.");
    expect(items[0].content).not.toContain("EIC's own note.");
    expect(items[0].content).not.toContain("Lisbon fund");
  });

  it("starts a lane from the seed and its own fork result, and replays that history unchanged", async () => {
    const swarm = await createSwarm();
    await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["EU"]);
    const messages = (await pool.query("SELECT id, role, content_json, parent_message_id, edited_from_message_id, created_at FROM task_messages WHERE task_id = $1", [lane.taskId])).rows;
    const setup = (await loadLane(pool, lane.taskId))!;
    const input = { contextStore: createDbContextStore(lane.taskId), taskId: lane.taskId, lane: setup, messages, branchLeafMessageId: messages[0].id, runtimeModel: "test-model" };

    const first = await prepareLaneRun(input);
    const second = await prepareLaneRun(input);

    expect(first.conversationItems).toEqual([
      { role: "user", content: "Find the programs." },
      { type: "function_call_output", call_id: "call_split", output: "EU" }
    ]);
    expect(second.conversationItems).toEqual(first.conversationItems);
    expect(second.promptEnvelope.sealed).toBe(true);
  });

  it("recovers a parked parent whose barrier was met without waking it", async () => {
    const swarm = await createSwarm();
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["Only lane"]);
    await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 32, reason: "lanes", laneIds: null });
    // The lane ends without the barrier check, as after a crash between the two.
    await pool.query("UPDATE task_swarm_lanes SET status = 'done', ended_at = now() WHERE task_id = $1", [lane.taskId]);
    await pool.query("UPDATE task_runs SET ended_at = now() WHERE task_id = $1", [lane.taskId]);
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(0);

    await recoverSwarmsOnce();
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
  });

  it("keeps diverge lanes blind to each other until their siblings have finished", async () => {
    const swarm = await createSwarm();
    await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [value, undercut] = await split(swarm, swarm.swarmTaskId, ["Value", "Undercut"], "diverge");
    await insertSwarmNote({
      swarmTaskId: swarm.swarmTaskId, authorTaskId: undercut.taskId, scopeParentTaskId: swarm.swarmTaskId, kind: "shared", content: "Go per-seat."
    });
    const valueContext = await laneContext(value.taskId);
    const execution = executionFor(await startRun(value.taskId, "agent_swarm_lane"));
    await appendSwarmNotes(execution, valueContext);
    expect(execution.state.dispatchState.conversationItems).toHaveLength(0);

    await submit(undercut.taskId);
    await appendSwarmNotes(execution, valueContext);
    expect(execution.state.dispatchState.conversationItems[0].content).toContain("Go per-seat.");
  });

  it("checks automatically once per user turn that used lanes", async () => {
    const swarm = await createSwarm();
    await userMessage(swarm.swarmTaskId, "Find the programs.");
    expect(await loadAutoCheckFiles(swarm.swarmTaskId)).toBeNull();

    await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["EU"]);
    await submit(lane.taskId);
    expect(await loadAutoCheckFiles(swarm.swarmTaskId)).toEqual([]);

    const check = await createCheckLane({
      swarm,
      parentTaskId: swarm.swarmTaskId,
      seed: { capabilities: seedCapabilities },
      focus: null,
      modelRoute: null,
      envRoot: "/env",
      buildBrief: () => "Check the table."
    });
    await submit(check.taskId);
    expect(await loadAutoCheckFiles(swarm.swarmTaskId)).toBeNull();

    await userMessage(swarm.swarmTaskId, "Thanks, one more thing.");
    expect(await loadAutoCheckFiles(swarm.swarmTaskId)).toBeNull();
  });

  it.each([undefined, "standard", "thorough"] as const)("persists %s Check effort across run-context reloads", async (reviewEffort) => {
    const swarm = await createSwarm();
    const check = await createCheckLane({
      swarm, parentTaskId: swarm.swarmTaskId, seed: { capabilities: seedCapabilities }, reviewEffort,
      focus: null, modelRoute: null, envRoot: "/env", buildBrief: () => "Review the draft."
    });
    const first = await laneContext(check.taskId);
    expect(first.lane?.review_effort).toBe(reviewEffort ?? "standard");
    const reloaded = await laneContext(check.taskId);
    expect(reloaded.lane?.review_effort).toBe(first.lane?.review_effort);
    expect(seedCapabilities).not.toHaveProperty("checkReviewEffort");
    expect((await loadLane(pool, check.taskId))?.review_effort).toBe(reviewEffort ?? "standard");
  });

  it.each(["done", "failed"] as const)("keeps a merged %s lane resumable for the configured user turns, then expires it", async (status) => {
    const swarm = await createSwarm({ dormantLaneTurns: 1 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["EIC"]);
    await submit(lane.taskId, status);
    await appendSwarmMergeMessage(executionFor(leaderJob), swarm);
    const dormant = () => withClient((client) => listDormantLanesInTx(client, {
      parentTaskId: swarm.swarmTaskId, swarmTaskId: swarm.swarmTaskId, dormantLaneTurns: 1
    }));
    expect((await dormant()).map((row) => row.task_id)).toEqual([lane.taskId]);

    await userMessage(swarm.swarmTaskId, "Go deeper on the EIC.");
    await resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: lane.taskId, message: "Go deeper on the EIC." });
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["running"]);
    const laneExecution = executionFor((await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [lane.taskId]))
      .rows.map((row) => ({ ...leaderJob, taskId: lane.taskId, runId: row.id, mode: "agent_swarm_lane" as const }))[0]);
    await appendLaneInbox(laneExecution, await laneContext(lane.taskId));
    expect(laneExecution.state.dispatchState.conversationItems[0].content).toContain("Go deeper on the EIC.");

    await submit(lane.taskId, status);
    await appendSwarmMergeMessage(executionFor(leaderJob), swarm);
    await userMessage(swarm.swarmTaskId, "Another question.");
    await userMessage(swarm.swarmTaskId, "And another.");
    expect(await dormant()).toEqual([]);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["expired"]);
    await expect(resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: lane.taskId, message: "Again." }))
      .rejects.toThrow(/can no longer be resumed/);
  });

  it("queues a failed lane's resume until capacity is free and delivers its new result once", async () => {
    const swarm = await createSwarm({ maxRunningLanes: 1 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [a, b] = await split(swarm, swarm.swarmTaskId, ["A", "B"]);
    const originalSeed = (await loadLane(pool, a.taskId))?.fork_seed_id;
    await submit(a.taskId, "failed", "Rate limited", 1);
    await appendSwarmMergeMessage(executionFor(leaderJob), swarm);
    await resumeLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: a.taskId, message: "The limit reset. Continue." });
    expect((await loadLane(pool, a.taskId))?.status).toBe("queued");
    expect(await pendingRuns(a.taskId)).toBe(0);
    await submit(b.taskId, "done", "B finished", 1);
    expect((await loadLane(pool, a.taskId))?.status).toBe("running");
    expect((await loadLane(pool, a.taskId))?.fork_seed_id).toBe(originalSeed);
    const run = (await pool.query("SELECT id, retry_sequence_no FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [a.taskId])).rows[0];
    expect(run.retry_sequence_no).toBe(1);
    const execution = executionFor({ ...leaderJob, taskId: a.taskId, runId: run.id, mode: "agent_swarm_lane" });
    await appendLaneInbox(execution, await laneContext(a.taskId));
    expect(execution.state.dispatchState.conversationItems[0].content).toContain("The limit reset. Continue.");
    await submit(a.taskId, "done", "Recovered result", 1);
    const leaderExecution = executionFor(leaderJob);
    await appendSwarmMergeMessage(leaderExecution, swarm);
    await appendSwarmMergeMessage(leaderExecution, swarm);
    const items = leaderExecution.state.dispatchState.conversationItems;
    expect(items).toHaveLength(1);
    expect(items[0].content).toContain("Recovered result");
  });

  it("stops a lane and its sub-lanes: queued ones end at once, working ones are told to submit", async () => {
    const swarm = await createSwarm({ maxRunningLanes: 1 });
    await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [eu, national] = await split(swarm, swarm.swarmTaskId, ["EU", "National"]);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["running", "queued"]);
    await expect(steerLane({ swarm, parentTaskId: eu.taskId, laneTaskId: national.taskId, message: "Hurry." }))
      .rejects.toThrow(/not one of your lanes/);

    await stopLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: national.taskId, discard: false });
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["running", "stopped"]);

    const euJob = (await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [eu.taskId]))
      .rows.map((row) => ({ taskId: eu.taskId, runId: row.id as string, workspaceId, environmentId, triggerSource: "web" as const, mode: "agent_swarm_lane" as const }))[0];
    const [eic] = await split(await laneContext(eu.taskId), eu.taskId, ["EIC"]);
    await parkSwarmRun({ job: euJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 1, reason: "lanes", laneIds: null });
    expect(await laneStatuses(eu.taskId)).toEqual(["running"]);

    await stopLane({ swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: eu.taskId, discard: false });
    const stops = await pool.query<{ lane_task_id: string }>(
      "SELECT lane_task_id FROM task_swarm_lane_inbox WHERE kind = 'stop' AND swarm_task_id = $1 ORDER BY created_at, lane_task_id",
      [swarm.swarmTaskId]
    );
    expect(stops.rows.map((row) => row.lane_task_id).sort()).toEqual([eu.taskId, eic.taskId].sort());

    const eicContext = await laneContext(eic.taskId);
    const eicRun = (await pool.query("SELECT id FROM task_runs WHERE task_id = $1 AND ended_at IS NULL", [eic.taskId])).rows[0];
    await appendLaneInbox(executionFor({ ...euJob, taskId: eic.taskId, runId: eicRun.id }), eicContext);
    expect(eicContext.forcedSubmitReason).toMatch(/stopped/);
  });

  it("gives a Check lane what the user wrote on the current branch, without the assistant's turns", async () => {
    const swarm = await createSwarm();
    const insert = async (role: string, text: string, parent: string | null) => (await pool.query<{ id: string }>(
      "INSERT INTO task_messages (task_id, role, content_json, parent_message_id) VALUES ($1, $2, $3::jsonb, $4) RETURNING id",
      [swarm.swarmTaskId, role, JSON.stringify({ text }), parent])).rows[0].id;
    const first = await insert("user", "Find the grants.", null);
    const reply = await insert("assistant", "My reasoning about grants.", first);
    await insert("user", "An abandoned edit.", reply);
    const second = await insert("user", "Only EU ones.", reply);

    expect(await loadBranchUserMessages(swarm.swarmTaskId, second)).toEqual(["Find the grants.", "Only EU ones."]);
  });

  it("divides the budget across lanes, minus the reserve, and lets a resume give a lane more", async () => {
    const swarm = await createSwarm({ budgetReservePercent: 10, dormantLaneTurns: 3 }, { tokenBudget: 1_000_000 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    await chargeSwarmStep(swarm, swarm.swarmTaskId, 100_000);
    const [eu, national] = await split(swarm, swarm.swarmTaskId, ["EU", "National"], "split", [3, 1]);
    const shares = async () => (await pool.query<{ share_tokens: string }>(
      "SELECT share_tokens FROM task_swarm_lanes WHERE parent_task_id = $1 ORDER BY created_at, task_id", [swarm.swarmTaskId]))
      .rows.map((row) => Number(row.share_tokens));
    expect(await shares()).toEqual([600_000, 200_000]);

    await chargeSwarmStep(await laneContext(eu.taskId), eu.taskId, 50_000);
    const spent = (await pool.query("SELECT spent_tokens FROM task_swarm_lanes WHERE task_id = $1", [eu.taskId])).rows[0];
    expect(Number(spent.spent_tokens)).toBe(50_000);
    await expect(split(swarm, swarm.swarmTaskId, ["One more"])).rejects.toThrow(/not enough for 1 lane/);

    await submit(eu.taskId);
    await submit(national.taskId);
    await appendSwarmMergeMessage(executionFor(leaderJob), swarm);
    // EU spent 50k; the leader now holds 1M - 100k reserve - 150k spent = 750k to give.
    await expect(withClient((client) => addResumeShareInTx(client, swarm, swarm.swarmTaskId, eu.taskId, 800_000)))
      .rejects.toThrow(/750,000 tokens left/);
    await resumeLane({
      swarm, parentTaskId: swarm.swarmTaskId, laneTaskId: eu.taskId, message: "Go deeper.",
      extraTokens: 100_000
    });
    expect(await shares()).toEqual([700_000, 200_000]);
  });

  it("ends a lane stopped from the task page while it had no run, and resumes its parent", async () => {
    const swarm = await createSwarm({ maxRunningLanes: 1 });
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [eu, national] = await split(swarm, swarm.swarmTaskId, ["EU", "National"]);
    await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 1, reason: "lanes", laneIds: null });
    await submit(eu.taskId);
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["done", "running"]);
    // The page's stop of a lane that has not started yet only flags it.
    await pool.query("UPDATE task_swarm_lanes SET status = 'queued' WHERE task_id = $1", [national.taskId]);
    await pool.query("UPDATE task_runs SET ended_at = now() WHERE task_id = $1", [national.taskId]);
    await pool.query("UPDATE tasks SET cancellation_requested = true WHERE id = $1", [national.taskId]);

    await recoverSwarmsOnce();
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["done", "stopped"]);
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
  });

  it("ends a lane whose run failed before its agent loop started, and resumes its parent", async () => {
    const swarm = await createSwarm();
    const leaderJob = await startRun(swarm.swarmTaskId, "agent_swarm_leader");
    const [lane] = await split(swarm, swarm.swarmTaskId, ["Check"]);
    await parkSwarmRun({ job: leaderJob, swarmTaskId: swarm.swarmTaskId, maxRunningLanes: 32, reason: "lanes", laneIds: null });
    // The worker's fallback settled the run and task outside the lane path.
    await pool.query("UPDATE task_runs SET ended_at = now(), exit_reason = 'error', error_summary = 'ENOSPC' WHERE task_id = $1", [lane.taskId]);
    await pool.query("UPDATE tasks SET status = 'failed', updated_at = now() - interval '1 minute' WHERE id = $1", [lane.taskId]);

    await recoverSwarmsOnce();
    expect(await laneStatuses(swarm.swarmTaskId)).toEqual(["failed"]);
    expect(await pendingRuns(swarm.swarmTaskId)).toBe(1);
  });
});
