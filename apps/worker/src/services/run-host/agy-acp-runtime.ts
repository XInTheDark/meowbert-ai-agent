import { resolveAgyAcpConfigForModel, type ModelUsageCounts } from "@meowbert/shared";
import { isIdleCompactionRun } from "@meowbert/run-executor/agent/idle-compaction";
import { BridgeSession, type BridgeCompletionMode } from "@meowbert/run-executor/bridge/index";
import type { AgyAccountLease } from "../agy-acp/agy-account-leases.js";
import { AgyAcpDriver } from "../agy-acp/agy-acp-driver.js";
import type { AgyRequestSampleBatch } from "../agy-acp/agy-prompt-usage-reporter.js";
import { ensureWorkerBridgeHost, type WorkerBridgeHost } from "../agy-acp/agy-bridge-host.js";
import { hydrateAgyProfileById, hydrateSelectedAgyProfile } from "../agy-acp/agy-profile-dir.js";
import { acquireRotationCredential } from "../agy-acp/agy-rotation.js";
import {
  agySessionPool,
  computeAgyPrefixFingerprint,
  type PooledAgyMatchCriteria,
  type PooledAgySession
} from "../agy-acp/agy-session-pool.js";
import type { ServerRunState } from "./bootstrap.js";

const AGY_CONNECT_TIMEOUT_MS = 60_000;
const AGY_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

/** Infers which terminal tool (or notes-only end) an ACP run must use from its job and turn tools. */
export function resolveAgyCompletionMode(run: ServerRunState, body: Record<string, unknown>): BridgeCompletionMode {
  if (isIdleCompactionRun(run.job)) return "notes_only";
  if (run.snapshot.task.workflow_type === "agent_swarm" && run.snapshot.task.workflow_internal_role === "lane") {
    return "swarm_lane";
  }
  const tools = Array.isArray(body.tools) ? body.tools : [];
  const names = new Set(
    tools
      .filter((tool): tool is { type?: unknown; name?: unknown } => typeof tool === "object" && tool !== null)
      .filter((tool) => tool.type === "function" && typeof tool.name === "string")
      .map((tool) => tool.name as string)
  );
  if (!names.has("final_response")) {
    if (names.has("submit_review")) return "workflow_review";
    if (names.has("submit_response")) return "workflow_response";
  }
  return "default";
}

/** One Antigravity ACP process serving a run, and the rotation lease on the account it is signed in as. */
export interface ActiveAgyRuntime {
  registrationId: string;
  sessionCode: string;
  credentialId: string;
  agyModel: string | null;
  agyThinkingLevel: string | null;
  session: BridgeSession;
  driver: AgyAcpDriver;
  bridgeHost: WorkerBridgeHost;
  lastInputLength: number;
  prefixFingerprint: string;
  webSearch: boolean;
  lease: AgyAccountLease | null;
}

export interface StartAgyRuntimeInput {
  run: ServerRunState;
  taskId: string;
  registrationId: string;
  requestBody: Record<string, unknown>;
  currentInputLength: number;
  completionMode: BridgeCompletionMode;
  avoidCredentialIds: ReadonlySet<string>;
  webSearch: boolean;
  signal?: AbortSignal;
  onUsage: (counts: ModelUsageCounts) => Promise<void>;
  onRequestSamples: (batch: AgyRequestSampleBatch) => Promise<void>;
}

interface RuntimeParts {
  input: StartAgyRuntimeInput;
  session: BridgeSession;
  bridgeHost: WorkerBridgeHost;
  lease: AgyAccountLease | null;
  prefixFingerprint: string;
}

function resumePooledRuntime(parts: RuntimeParts, pooled: PooledAgySession): ActiveAgyRuntime {
  const { input, session, bridgeHost } = parts;
  bridgeHost.registry.register({
    runId: input.registrationId,
    taskId: input.taskId,
    mode: "sandbox",
    session,
    sessionCode: pooled.sessionCode
  });
  void pooled.driver.runFollowUpTurn({
    bridgeSession: session,
    previousInputLength: pooled.lastInputLength,
    completionMode: input.completionMode,
    onUsage: input.onUsage,
    onRequestSamples: input.onRequestSamples
  });
  return {
    registrationId: input.registrationId,
    sessionCode: pooled.sessionCode,
    credentialId: pooled.credentialId,
    agyModel: pooled.agyModel,
    agyThinkingLevel: pooled.agyThinkingLevel,
    session,
    driver: pooled.driver,
    bridgeHost,
    lastInputLength: input.currentInputLength,
    prefixFingerprint: parts.prefixFingerprint,
    webSearch: input.webSearch,
    lease: parts.lease
  };
}

async function startFreshRuntime(parts: RuntimeParts, criteria: PooledAgyMatchCriteria): Promise<ActiveAgyRuntime> {
  const { input, session, bridgeHost, lease } = parts;
  const profileOptions = { taskId: input.taskId, webSearch: input.webSearch };
  const profile = lease
    ? await hydrateAgyProfileById(lease.credentialId, profileOptions)
    : await hydrateSelectedAgyProfile(profileOptions);
  const handoff = bridgeHost.registry.register({ runId: input.registrationId, taskId: input.taskId, mode: "sandbox", session });
  const driver = new AgyAcpDriver({
    profile,
    bridgeHost,
    bridgeSession: session,
    sessionCode: handoff.sessionCode,
    webSearch: input.webSearch,
    completionMode: input.completionMode,
    agyModel: criteria.agyModel,
    agyThinkingLevel: criteria.agyThinkingLevel,
    keepAliveOnComplete: true,
    onUsage: input.onUsage,
    onRequestSamples: input.onRequestSamples
  });
  void driver.start();
  return {
    registrationId: input.registrationId,
    sessionCode: handoff.sessionCode,
    credentialId: profile.credentialId,
    agyModel: criteria.agyModel,
    agyThinkingLevel: criteria.agyThinkingLevel,
    session,
    driver,
    bridgeHost,
    lastInputLength: input.currentInputLength,
    prefixFingerprint: parts.prefixFingerprint,
    webSearch: input.webSearch,
    lease
  };
}

async function buildRuntime(input: StartAgyRuntimeInput, criteria: PooledAgyMatchCriteria, lease: AgyAccountLease | null) {
  // Under smart rotation this worker's parked sessions on the old account must not outlive a switch.
  if (lease?.switchedAccount) agySessionPool.evictOtherAccounts(lease.credentialId);
  const bridgeHost = await ensureWorkerBridgeHost();
  const session = new BridgeSession({
    connectTimeoutMs: AGY_CONNECT_TIMEOUT_MS,
    idleTimeoutMs: AGY_IDLE_TIMEOUT_MS,
    promptOptions: {
      allowStagedMediaRead: true,
      allowNativeFileViewing: input.run.job.executionTarget?.kind !== "local",
      allowNativeWebTools: input.webSearch,
      completionMode: input.completionMode
    }
  });
  const prefixFingerprint = computeAgyPrefixFingerprint(input.requestBody, input.currentInputLength);
  const parts: RuntimeParts = { input, session, bridgeHost, lease, prefixFingerprint };
  const pooled = input.avoidCredentialIds.size === 0
    ? agySessionPool.take(input.taskId, { ...criteria, ...(lease ? { credentialId: lease.credentialId } : {}) })
    : null;
  return pooled ? resumePooledRuntime(parts, pooled) : startFreshRuntime(parts, criteria);
}

/**
 * Leases the account rotation picks (or uses the selected account when rotation is off), then hooks onto
 * the task's parked session when it is on that account, or starts a fresh ACP process.
 */
export async function startAgyRuntime(input: StartAgyRuntimeInput): Promise<ActiveAgyRuntime> {
  await agySessionPool.waitForPendingPark(input.taskId, input.signal);
  const agyConfig = resolveAgyAcpConfigForModel(input.run.bootstrap.runtime.model, input.run.snapshot.platform_model_metadata);
  const criteria: PooledAgyMatchCriteria = {
    agyModel: agyConfig.agyModel,
    agyThinkingLevel: agyConfig.agyThinkingLevel,
    webSearch: input.webSearch,
    currentInputLength: input.currentInputLength,
    requestBody: input.requestBody
  };
  const lease = await acquireRotationCredential({
    model: agyConfig.agyModel,
    preferCredentialId: input.avoidCredentialIds.size === 0 ? agySessionPool.peekCredentialId(input.taskId, criteria) : null,
    avoidCredentialIds: input.avoidCredentialIds,
    signal: input.signal
  });
  try {
    return await buildRuntime(input, criteria, lease);
  } catch (error) {
    await lease?.release();
    throw error;
  }
}

function logDriverError(action: string, runId: string, error: unknown): void {
  console.warn(`[agy-acp] Error ${action} Antigravity ACP driver`, {
    runId,
    error: error instanceof Error ? error.message : String(error)
  });
}

/** Stops the process, then gives up its account so rotation may switch. */
export function stopAgyRuntime(
  runtime: ActiveAgyRuntime,
  runId: string,
  gracefulPromptWaitMs: number,
  taskId?: string
): Promise<void> {
  const stopPromise = (async () => {
    try {
      await runtime.driver.stop({ gracefulPromptWaitMs });
    } catch (error) {
      logDriverError("stopping", runId, error);
    } finally {
      await runtime.lease?.release();
    }
  })();
  if (taskId) {
    agySessionPool.trackPendingPark(taskId, stopPromise);
  }
  return stopPromise;
}

/** Parks the process for a follow-up run once its turn is idle. A parked process sends nothing, so it holds no lease. */
export function parkAgyRuntime(
  runtime: ActiveAgyRuntime,
  input: { taskId: string; runId: string; ttlMs: number; gracefulPromptWaitMs: number; priority?: boolean }
): Promise<void> {
  const parkPromise = (async () => {
    try {
      if (await runtime.driver.waitForTurnIdle(input.gracefulPromptWaitMs)) {
        agySessionPool.park({
          taskId: input.taskId,
          sessionCode: runtime.sessionCode,
          credentialId: runtime.credentialId,
          driver: runtime.driver,
          agyModel: runtime.agyModel,
          agyThinkingLevel: runtime.agyThinkingLevel,
          webSearch: runtime.webSearch,
          lastInputLength: runtime.lastInputLength,
          prefixFingerprint: runtime.prefixFingerprint,
          ...(input.priority ? { priority: true } : {})
        }, input.ttlMs);
      } else {
        await runtime.driver.stop({ gracefulPromptWaitMs: 0 });
      }
    } catch (error) {
      logDriverError("parking", input.runId, error);
    } finally {
      await runtime.lease?.release();
    }
  })();
  agySessionPool.trackPendingPark(input.taskId, parkPromise);
  return parkPromise;
}
