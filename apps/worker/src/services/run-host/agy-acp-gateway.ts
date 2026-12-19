import {
  resolveAgyAcpConfigForModel,
  resolveIdleCompactionForModel,
  type ModelUsageCounts,
  type TaskExecutionJob
} from "@meowbert/shared";
import type { BridgeSession } from "@meowbert/run-executor/bridge/index";
import { resolveRunToolOptions } from "@meowbert/run-executor/agent/runtime";
import { StatefulSessionLostError, type ModelGateway } from "@meowbert/run-executor/agent/ports/model-gateway";
import type { RunFinishedOutcome } from "@meowbert/run-executor/agent/ports/run-environment";
import { query } from "../../lib/db.js";
import { chargeSwarmStep } from "../agent-swarm/budget.js";
import { loadSwarmRunContext } from "../agent-swarm/config.js";
import { recordRotationFailure } from "../agy-acp/agy-rotation.js";
import { agySessionPool } from "../agy-acp/agy-session-pool.js";
import { platformUsageRecorder } from "../tasks/platform-usage.js";
import { parkAgyRuntime, startAgyRuntime, stopAgyRuntime, type ActiveAgyRuntime } from "./agy-acp-runtime.js";
import type { ServerRunState } from "./bootstrap.js";

const GRACEFUL_USAGE_WAIT_MS = 5_000;
const MAX_ACP_SESSION_RESTARTS_PER_TURN = 2;
const MAX_QUOTA_SWITCHES_PER_TURN = 20;

export interface AgyAwareModelGatewayOptions {
  job: TaskExecutionJob;
  requireRun: () => ServerRunState;
  directModels: ModelGateway;
  reportTurnUsageError: (message: string) => Promise<void>;
}

async function chargeDelayedAgyBudgets(run: ServerRunState, weightedTokens: number): Promise<void> {
  const tokens = Math.max(0, Math.floor(weightedTokens));
  if (tokens <= 0) return;
  await query("UPDATE tasks SET spent_tokens = spent_tokens + $2 WHERE id = $1", [run.job.taskId, tokens]).catch(() => undefined);
  const swarm = await loadSwarmRunContext(run.snapshot.task, run.snapshot.platform_model_routers ?? []).catch(() => null);
  if (swarm) {
    await chargeSwarmStep(swarm, run.job.taskId, tokens).catch(() => undefined);
  }
}

async function recordAgyUsage(
  run: ServerRunState,
  counts: ModelUsageCounts,
  reportTurnUsageError: (message: string) => Promise<void>
): Promise<void> {
  try {
    const cost = await platformUsageRecorder.computeCost(run.bootstrap.runtime.model, counts);
    if (run.billing) {
      await platformUsageRecorder.recordEvent(run.billing, counts, cost);
    }
    const budgetTokens = cost.weightedTokens > 0
      ? cost.weightedTokens
      : counts.inputTokens + counts.outputTokens;
    await chargeDelayedAgyBudgets(run, budgetTokens);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await reportTurnUsageError(`Failed to record Antigravity token usage: ${message}`);
  }
}

function attachLiveContextUsage(
  response: Awaited<ReturnType<BridgeSession["handleModelTurn"]>>,
  contextUsage: { used: number; size: number } | null
): void {
  if (!contextUsage || contextUsage.used <= 0) return;
  (response as { usage?: unknown }).usage = {
    input_tokens: contextUsage.used,
    input_tokens_details: { cached_tokens: 0 },
    output_tokens: 0,
    output_tokens_details: { reasoning_tokens: 0 },
    total_tokens: contextUsage.used
  };
}

export function createAgyAwareModelGateway(options: AgyAwareModelGatewayOptions): {
  models: ModelGateway;
  onRunFinished: (outcome: RunFinishedOutcome) => void;
} {
  let active: ActiveAgyRuntime | null = null;
  let starting: Promise<ActiveAgyRuntime> | null = null;
  let sessionEpoch = 0;

  function resolveIdlePoolTtlMs(run: ServerRunState): number {
    const settings = resolveIdleCompactionForModel(
      run.bootstrap.runtime.model,
      run.snapshot.platform_model_metadata
    );
    return Math.max(0, settings.promptCacheTtlSeconds * 1000);
  }

  function idlePoolTtlMs(): number {
    try { return resolveIdlePoolTtlMs(options.requireRun()); } catch { return 0; }
  }

  function retireActive(outcome: RunFinishedOutcome, allowPark = false): Promise<void> {
    const current = active;
    active = null;
    if (!current) return Promise.resolve();
    current.session.onRunEnded(outcome);
    current.bridgeHost.registry.unregister(current.registrationId);
    const gracefulPromptWaitMs = outcome.status === "completed" ? GRACEFUL_USAGE_WAIT_MS : 0;
    const ttlMs = allowPark && outcome.status === "completed" && outcome.sessionRetention !== "discard"
      ? idlePoolTtlMs()
      : 0;
    if (ttlMs > 0) {
      return parkAgyRuntime(current, {
        taskId: options.job.taskId,
        runId: options.job.runId,
        ttlMs,
        gracefulPromptWaitMs,
        priority: outcome.sessionRetention === "priority"
      });
    }
    return stopAgyRuntime(current, options.job.runId, gracefulPromptWaitMs);
  }

  async function ensureActive(
    run: ServerRunState,
    currentInputLength: number,
    avoidCredentialIds: ReadonlySet<string>,
    signal: AbortSignal | undefined
  ): Promise<ActiveAgyRuntime> {
    const webSearch = resolveRunToolOptions(run.snapshot, run.job, run.bootstrap.memoryEnabled).webSearch === true;
    if (active && currentInputLength < active.lastInputLength) {
      await retireActive({
        status: "completed",
        message: "Context window rolled over after prompt cache expiry; continuing in a fresh ACP session."
      });
    } else if (active && active.webSearch !== webSearch) {
      await retireActive({
        status: "completed",
        message: "Web search setting changed; continuing in a fresh ACP session."
      });
    }
    if (active) return active;
    if (starting) return starting;

    const registrationId = sessionEpoch === 0 ? options.job.runId : `${options.job.runId}:e${sessionEpoch}`;
    sessionEpoch += 1;
    starting = startAgyRuntime({
      run,
      taskId: options.job.taskId,
      registrationId,
      currentInputLength,
      avoidCredentialIds,
      webSearch,
      signal,
      onUsage: (counts: ModelUsageCounts) => recordAgyUsage(run, counts, options.reportTurnUsageError)
    }).then((runtime) => {
      active = runtime;
      return runtime;
    }).finally(() => {
      starting = null;
    });
    return starting;
  }

  // The driver closes its BridgeSession with fail() when the Antigravity process or
  // account breaks (quota exhausted, account switched, crash, watchdog). The run
  // itself is still healthy, so the turn can be replayed on a fresh ACP session,
  // which receives the full conversation through meowbert_start. With rotation on, an account
  // that ran out of quota is replaced by the next one without using up a restart.
  function failedAcpSessionMessage(runtime: ActiveAgyRuntime, error: unknown, signal?: AbortSignal): string | null {
    if (signal?.aborted || active !== runtime) return null;
    if (runtime.session.getStatus() !== "completed") return null;
    return error instanceof Error ? error.message : String(error);
  }

  async function runTurnWithSessionRestarts(
    run: ServerRunState,
    request: Parameters<ModelGateway["create"]>[0],
    currentInputLength: number
  ) {
    const avoidCredentialIds = new Set<string>();
    let restarts = 0;
    let quotaSwitches = 0;
    for (;;) {
      const runtime = await ensureActive(run, currentInputLength, avoidCredentialIds, request.signal);
      runtime.lastInputLength = currentInputLength;
      try {
        const response = await runtime.session.handleModelTurn(request.body, request.signal);
        return { runtime, response };
      } catch (error) {
        const failure = failedAcpSessionMessage(runtime, error, request.signal);
        if (failure === null) throw error;
        avoidCredentialIds.add(runtime.credentialId);
        const switchedForQuota = await recordRotationFailure({
          credentialId: runtime.credentialId,
          model: resolveAgyAcpConfigForModel(run.bootstrap.runtime.model, run.snapshot.platform_model_metadata).agyModel,
          message: failure
        });
        // The run may have ended while the failure was recorded; a new session would outlive it.
        if (request.signal?.aborted || active !== runtime) throw error;
        if (switchedForQuota && quotaSwitches < MAX_QUOTA_SWITCHES_PER_TURN) quotaSwitches += 1;
        else if (restarts < MAX_ACP_SESSION_RESTARTS_PER_TURN) restarts += 1;
        else throw error;
        console.warn("[agy-acp] Antigravity ACP session failed; restarting in a fresh session", {
          runId: options.job.runId,
          attempt: restarts + quotaSwitches,
          error: failure
        });
        // Wait for the old process to stop and give up its account, so rotation can switch at once.
        await retireActive({ status: "failed", message: failure });
        if (request.rolloverOnSessionLoss) {
          throw new StatefulSessionLostError(failure);
        }
      }
    }
  }

  const models: ModelGateway = {
    async create(request) {
      const run = options.requireRun();
      if (run.bootstrap.runtime.modelType !== "agy_acp") {
        return options.directModels.create(request);
      }
      if (request.purpose === "compaction") {
        throw new Error("Context compaction is disabled during Antigravity ACP runs.");
      }
      if (request.purpose !== "turn") {
        return options.directModels.create(request);
      }
      if (active && request.headers?.["x-meridian-fork-from"]) {
        throw new Error("Forked sub-requests cannot reuse an active Antigravity ACP session.");
      }
      const currentInputLength = Array.isArray(request.body.input) ? request.body.input.length : 0;
      const { runtime, response } = await runTurnWithSessionRestarts(run, request, currentInputLength);
      attachLiveContextUsage(response, runtime.driver.getLatestContextUsage());
      // Return 0 so loop/harness budgets don't double-charge live context occupancy;
      // actual turn cost is charged directly in onUsage when ACP returns result.usage.
      return { response, weightedTokens: 0 };
    },
    isQuotaExceeded: () => options.directModels.isQuotaExceeded?.() ?? Promise.resolve(false),
    hasLiveSession: () => {
      const run = options.requireRun();
      if (run.bootstrap.runtime.modelType !== "agy_acp") return true;
      if (active?.driver.isAlive()) return true;
      const agyConfig = resolveAgyAcpConfigForModel(
        run.bootstrap.runtime.model,
        run.snapshot.platform_model_metadata
      );
      const webSearch = resolveRunToolOptions(run.snapshot, run.job, run.bootstrap.memoryEnabled).webSearch === true;
      return agySessionPool.has(options.job.taskId, {
        agyModel: agyConfig.agyModel,
        agyThinkingLevel: agyConfig.agyThinkingLevel,
        webSearch
      });
    },
    stageNativeFile: async (input) => {
      const current = active;
      if (!current) {
        throw new Error("No active Antigravity ACP session is available to stage files.");
      }
      return current.bridgeHost.stageLocalFile(current.sessionCode, input);
    }
  };

  function onRunFinished(outcome: RunFinishedOutcome): void {
    void retireActive(outcome, true);
  }

  return { models, onRunFinished };
}
