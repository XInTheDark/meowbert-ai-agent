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
import type { AgyRequestSampleBatch } from "../agy-acp/agy-prompt-usage-reporter.js";
import { insertAgyRequestSamples } from "../agy-acp/agy-request-samples.js";
import { recordRotationFailure } from "../agy-acp/agy-rotation.js";
import { computeAgyPrefixFingerprint } from "../agy-acp/agy-prefix-fingerprint.js";
import { agySessionPool } from "../agy-acp/agy-session-pool.js";
import { discardKeptAgySession, hasKeptAgySession } from "../agy-acp/agy-session-resume.js";
import { platformUsageRecorder } from "../tasks/platform-usage.js";
import {
  parkAgyRuntime,
  resolveAgyCompletionMode,
  startAgyRuntime,
  stopAgyRuntime,
  type ActiveAgyRuntime
} from "./agy-acp-runtime.js";
import type { ServerRunState } from "./bootstrap.js";

const GRACEFUL_USAGE_WAIT_MS = 10_000;
const GRACEFUL_PARK_WAIT_MS = 30_000;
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

// The samples only feed the admin cache lifetime monitor, so a failed insert never affects the run.
async function recordAgyRequestSamples(run: ServerRunState, batch: AgyRequestSampleBatch): Promise<void> {
  try {
    await insertAgyRequestSamples(run.bootstrap.runtime.model, batch);
  } catch (error) {
    console.warn("[agy-acp] Failed to store Antigravity request samples", {
      runId: run.job.runId,
      error: error instanceof Error ? error.message : String(error)
    });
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
  onRunFinished: (outcome: RunFinishedOutcome) => Promise<void>;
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
    const ttlMs = allowPark && outcome.status === "completed" && outcome.sessionRetention !== "discard"
      ? idlePoolTtlMs()
      : 0;
    if (ttlMs > 0) {
      return parkAgyRuntime(current, {
        taskId: options.job.taskId,
        runId: options.job.runId,
        ttlMs,
        gracefulPromptWaitMs: GRACEFUL_PARK_WAIT_MS,
        priority: outcome.sessionRetention === "priority"
      });
    }
    const gracefulPromptWaitMs = outcome.status === "completed" ? GRACEFUL_USAGE_WAIT_MS : 0;
    return stopAgyRuntime(current, options.job.runId, gracefulPromptWaitMs, options.job.taskId);
  }

  function isSessionUsable(runtime: ActiveAgyRuntime): boolean {
    const status = runtime.session.getStatus();
    return runtime.driver.isAlive() && (status === "connected" || status === "waiting_for_start");
  }

  async function ensureActive(
    run: ServerRunState,
    request: Parameters<ModelGateway["create"]>[0],
    currentInputLength: number,
    avoidCredentialIds: ReadonlySet<string>
  ): Promise<ActiveAgyRuntime> {
    const requestBody = request.body;
    const webSearch = resolveRunToolOptions(run.snapshot, run.job, run.bootstrap.memoryEnabled).webSearch === true;
    const agyConfig = resolveAgyAcpConfigForModel(run.bootstrap.runtime.model, run.snapshot.platform_model_metadata);
    const completionMode = resolveAgyCompletionMode(run, requestBody);
    if (active) {
      const prefixChanged = currentInputLength < active.lastInputLength
        || computeAgyPrefixFingerprint(requestBody, active.lastInputLength) !== active.prefixFingerprint;
      if (!isSessionUsable(active)) {
        await retireActive({
          status: "failed",
          message: "Antigravity ACP session ended; continuing in a fresh ACP session."
        });
      } else if (active.agyModel !== agyConfig.agyModel || active.agyThinkingLevel !== agyConfig.agyThinkingLevel) {
        await retireActive({
          status: "completed",
          message: "Model changed; continuing in a fresh ACP session."
        });
      } else if (active.webSearch !== webSearch) {
        await retireActive({
          status: "completed",
          message: "Web search setting changed; continuing in a fresh ACP session."
        });
      } else if (prefixChanged) {
        await retireActive({
          status: "completed",
          message: "Context window changed; continuing in a fresh ACP session."
        });
      }
    }
    if (active) return active;
    if (starting) return starting;

    const registrationId = sessionEpoch === 0 ? options.job.runId : `${options.job.runId}:e${sessionEpoch}`;
    sessionEpoch += 1;
    starting = startAgyRuntime({
      run,
      taskId: options.job.taskId,
      registrationId,
      requestBody,
      currentInputLength,
      completionMode,
      avoidCredentialIds,
      webSearch,
      rolloverOnSessionLoss: request.rolloverOnSessionLoss === true,
      signal: request.signal,
      onUsage: (counts: ModelUsageCounts) => recordAgyUsage(run, counts, options.reportTurnUsageError),
      onRequestSamples: (batch) => recordAgyRequestSamples(run, batch)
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
      const runtime = await ensureActive(run, request, currentInputLength, avoidCredentialIds);
      runtime.lastInputLength = currentInputLength;
      runtime.prefixFingerprint = computeAgyPrefixFingerprint(request.body, currentInputLength);
      try {
        const response = await runtime.session.handleModelTurn(request.body, request.signal);
        return { runtime, response };
      } catch (error) {
        if (request.signal?.aborted) {
          if (active === runtime) {
            const reason = error instanceof Error ? error.message : String(error);
            await retireActive({ status: "cancelled", message: reason });
          }
          throw error;
        }
        const failure = failedAcpSessionMessage(runtime, error, request.signal);
        if (failure === null) throw error;
        avoidCredentialIds.add(runtime.credentialId);
        const switchedForQuota = await recordRotationFailure({
          credentialId: runtime.credentialId,
          model: resolveAgyAcpConfigForModel(run.bootstrap.runtime.model, run.snapshot.platform_model_metadata).agyModel,
          message: failure
        });
        // Wait for the old process to stop and release its lease before retrying, falling back, or throwing.
        const stillCurrent = active === runtime;
        if (stillCurrent) {
          await retireActive({ status: "failed", message: failure });
        }
        if (request.signal?.aborted || !stillCurrent) throw error;
        if (switchedForQuota && quotaSwitches < MAX_QUOTA_SWITCHES_PER_TURN) quotaSwitches += 1;
        else if (restarts < MAX_ACP_SESSION_RESTARTS_PER_TURN) restarts += 1;
        else throw error;
        if (request.rolloverOnSessionLoss) {
          console.warn("[agy-acp] Antigravity ACP session failed; handing it back to the run to roll over", {
            runId: options.job.runId,
            error: failure
          });
          throw new StatefulSessionLostError(failure);
        }
        console.warn("[agy-acp] Antigravity ACP session failed; restarting in a fresh session", {
          runId: options.job.runId,
          attempt: restarts + quotaSwitches,
          error: failure
        });
      }
    }
  }

  const models: ModelGateway = {
    async create(request) {
      const run = options.requireRun();
      if (run.bootstrap.runtime.modelType !== "agy_acp") {
        if (active) {
          await retireActive({
            status: "completed",
            message: "Model switched away from Antigravity ACP; closing ACP session."
          });
        }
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
      // actual cost is charged directly in onUsage, request by request as agy records them.
      return { response, weightedTokens: 0 };
    },
    isQuotaExceeded: () => options.directModels.isQuotaExceeded?.() ?? Promise.resolve(false),
    hasLiveSession: async () => {
      const run = options.requireRun();
      if (run.bootstrap.runtime.modelType !== "agy_acp") return true;
      if (active?.driver.isAlive()) return true;
      await agySessionPool.waitForPendingPark(options.job.taskId);
      const agyConfig = resolveAgyAcpConfigForModel(
        run.bootstrap.runtime.model,
        run.snapshot.platform_model_metadata
      );
      const webSearch = resolveRunToolOptions(run.snapshot, run.job, run.bootstrap.memoryEnabled).webSearch === true;
      const criteria = {
        agyModel: agyConfig.agyModel,
        agyThinkingLevel: agyConfig.agyThinkingLevel,
        webSearch
      };
      return agySessionPool.has(options.job.taskId, criteria)
        || await hasKeptAgySession(options.job.taskId, criteria);
    },
    stageNativeFile: async (input) => {
      const current = active;
      if (!current) {
        throw new Error("No active Antigravity ACP session is available to stage files.");
      }
      return current.bridgeHost.stageLocalFile(current.sessionCode, input);
    }
  };

  async function onRunFinished(outcome: RunFinishedOutcome): Promise<void> {
    if (outcome.sessionRetention === "discard") {
      if (!active) agySessionPool.evict(options.job.taskId);
      await agySessionPool.waitForPendingPark(options.job.taskId);
      await discardKeptAgySession(options.job.taskId);
    }
    await retireActive(outcome, true);
  }

  return { models, onRunFinished };
}
