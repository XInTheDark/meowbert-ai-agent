import {
  resolveAgyAcpConfigForModel,
  resolveIdleCompactionForModel,
  type ModelUsageCounts,
  type TaskExecutionJob
} from "@meowbert/shared";
import { BridgeSession } from "@meowbert/run-executor/bridge/index";
import { resolveRunToolOptions } from "@meowbert/run-executor/agent/runtime";
import type { ModelGateway } from "@meowbert/run-executor/agent/ports/model-gateway";
import type { RunFinishedOutcome } from "@meowbert/run-executor/agent/ports/run-environment";
import { query } from "../../lib/db.js";
import { chargeSwarmStep } from "../agent-swarm/budget.js";
import { loadSwarmRunContext } from "../agent-swarm/config.js";
import { AgyAcpDriver } from "../agy-acp/agy-acp-driver.js";
import { ensureWorkerBridgeHost, type WorkerBridgeHost } from "../agy-acp/agy-bridge-host.js";
import { hydrateAgyProfileById, hydrateSelectedAgyProfile } from "../agy-acp/agy-profile-dir.js";
import { pickRotationCredential, recordRotationFailure } from "../agy-acp/agy-rotation.js";
import { agySessionPool } from "../agy-acp/agy-session-pool.js";
import { platformUsageRecorder } from "../tasks/platform-usage.js";
import type { ServerRunState } from "./bootstrap.js";

const AGY_CONNECT_TIMEOUT_MS = 60_000;
const AGY_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const GRACEFUL_USAGE_WAIT_MS = 5_000;
const MAX_ACP_SESSION_RESTARTS_PER_TURN = 2;
const MAX_QUOTA_SWITCHES_PER_TURN = 20;

interface ActiveAgyRuntime {
  registrationId: string;
  sessionCode: string;
  credentialId: string;
  agyModel: string | null;
  agyThinkingLevel: string | null;
  session: BridgeSession;
  driver: AgyAcpDriver;
  bridgeHost: WorkerBridgeHost;
  lastInputLength: number;
  webSearch: boolean;
}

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

  function retireActive(outcome: RunFinishedOutcome, allowPark = false): void {
    const current = active;
    active = null;
    if (!current) return;
    current.session.onRunEnded(outcome);
    current.bridgeHost.registry.unregister(current.registrationId);
    const gracefulPromptWaitMs = outcome.status === "completed" ? GRACEFUL_USAGE_WAIT_MS : 0;
    if (allowPark && outcome.status === "completed") {
      const ttlMs = (() => {
        try { return resolveIdlePoolTtlMs(options.requireRun()); } catch { return 0; }
      })();
      if (ttlMs > 0) {
        void current.driver.waitForTurnIdle(gracefulPromptWaitMs).then((idle) => {
          if (idle) {
            agySessionPool.park({
              taskId: options.job.taskId,
              sessionCode: current.sessionCode,
              credentialId: current.credentialId,
              driver: current.driver,
              agyModel: current.agyModel,
              agyThinkingLevel: current.agyThinkingLevel,
              webSearch: current.webSearch,
              lastInputLength: current.lastInputLength
            }, ttlMs);
          } else {
            return current.driver.stop({ gracefulPromptWaitMs: 0 });
          }
        }).catch((error) => {
          console.warn("[agy-acp] Error parking Antigravity ACP driver", {
            runId: options.job.runId,
            error: error instanceof Error ? error.message : String(error)
          });
        });
        return;
      }
    }
    void current.driver.stop({ gracefulPromptWaitMs }).catch((error) => {
      console.warn("[agy-acp] Error stopping Antigravity ACP driver", {
        runId: options.job.runId,
        error: error instanceof Error ? error.message : String(error)
      });
    });
  }

  async function ensureActive(
    run: ServerRunState,
    currentInputLength: number,
    avoidCredentialIds: ReadonlySet<string>
  ): Promise<ActiveAgyRuntime> {
    const webSearch = resolveRunToolOptions(run.snapshot, run.job, run.bootstrap.memoryEnabled).webSearch === true;
    if (active && currentInputLength < active.lastInputLength) {
      retireActive({
        status: "completed",
        message: "Context window rolled over after prompt cache expiry; continuing in a fresh ACP session."
      });
    } else if (active && active.webSearch !== webSearch) {
      retireActive({
        status: "completed",
        message: "Web search setting changed; continuing in a fresh ACP session."
      });
    }
    if (active) return active;
    if (starting) return starting;

    starting = (async () => {
      const agyConfig = resolveAgyAcpConfigForModel(
        run.bootstrap.runtime.model,
        run.snapshot.platform_model_metadata
      );
      const bridgeHost = await ensureWorkerBridgeHost();
      const session = new BridgeSession({
        connectTimeoutMs: AGY_CONNECT_TIMEOUT_MS,
        idleTimeoutMs: AGY_IDLE_TIMEOUT_MS,
        promptOptions: {
          allowStagedMediaRead: true,
          allowNativeWebTools: webSearch
        }
      });
      const registrationId = sessionEpoch === 0 ? options.job.runId : `${options.job.runId}:e${sessionEpoch}`;
      sessionEpoch += 1;
      const onUsage = async (counts: ModelUsageCounts) => {
        await recordAgyUsage(run, counts, options.reportTurnUsageError);
      };

      const pooled = avoidCredentialIds.size === 0
        ? agySessionPool.take(options.job.taskId, {
            agyModel: agyConfig.agyModel,
            agyThinkingLevel: agyConfig.agyThinkingLevel,
            webSearch,
            currentInputLength
          })
        : null;
      if (pooled) {
        bridgeHost.registry.register({
          runId: registrationId,
          taskId: options.job.taskId,
          mode: "sandbox",
          session,
          sessionCode: pooled.sessionCode
        });
        void pooled.driver.runFollowUpTurn({
          bridgeSession: session,
          previousInputLength: pooled.lastInputLength,
          onUsage
        });
        const runtime: ActiveAgyRuntime = {
          registrationId,
          sessionCode: pooled.sessionCode,
          credentialId: pooled.credentialId,
          agyModel: pooled.agyModel,
          agyThinkingLevel: pooled.agyThinkingLevel,
          session,
          driver: pooled.driver,
          bridgeHost,
          lastInputLength: currentInputLength,
          webSearch
        };
        active = runtime;
        return runtime;
      }

      const profileOptions = { taskId: options.job.taskId, webSearch };
      const rotated = await pickRotationCredential({ model: agyConfig.agyModel, avoidCredentialIds });
      const profile = rotated
        ? await hydrateAgyProfileById(rotated, profileOptions)
        : await hydrateSelectedAgyProfile(profileOptions);
      const handoff = bridgeHost.registry.register({
        runId: registrationId,
        taskId: options.job.taskId,
        mode: "sandbox",
        session
      });
      const driver = new AgyAcpDriver({
        profile,
        bridgeHost,
        bridgeSession: session,
        sessionCode: handoff.sessionCode,
        webSearch,
        agyModel: agyConfig.agyModel,
        agyThinkingLevel: agyConfig.agyThinkingLevel,
        keepAliveOnComplete: true,
        onUsage
      });
      void driver.start();
      const runtime: ActiveAgyRuntime = {
        registrationId,
        sessionCode: handoff.sessionCode,
        credentialId: profile.credentialId,
        agyModel: agyConfig.agyModel,
        agyThinkingLevel: agyConfig.agyThinkingLevel,
        session,
        driver,
        bridgeHost,
        lastInputLength: currentInputLength,
        webSearch
      };
      active = runtime;
      return runtime;
    })().finally(() => {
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
      const runtime = await ensureActive(run, currentInputLength, avoidCredentialIds);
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
        retireActive({ status: "failed", message: failure });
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
    }
  };

  function onRunFinished(outcome: RunFinishedOutcome): void {
    retireActive(outcome, true);
  }

  return { models, onRunFinished };
}
