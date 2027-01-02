import { resolveAgyAcpConfigForModel, type ModelUsageCounts } from "@meowbert/shared";
import { isIdleCompactionRun } from "@meowbert/run-executor/agent/idle-compaction";
import { StatefulSessionLostError } from "@meowbert/run-executor/agent/ports/model-gateway";
import {
  BridgeSession,
  listDirectMeowbertToolNames,
  type BridgeCompletionMode
} from "@meowbert/run-executor/bridge/index";
import type { AgyAccountLease } from "../agy-acp/agy-account-leases.js";
import { AgyAcpDriver, type AgyResumeTarget } from "../agy-acp/agy-acp-driver.js";
import { restoreAgyConversation } from "../agy-acp/agy-conversation-archive.js";
import type { AgyRequestSampleBatch } from "../agy-acp/agy-prompt-usage-reporter.js";
import { ensureWorkerBridgeHost, type WorkerBridgeHost } from "../agy-acp/agy-bridge-host.js";
import {
  hydrateAgyProfileById,
  hydrateSelectedAgyProfile,
  type HydrateAgyProfileOptions,
  type HydratedAgyProfile
} from "../agy-acp/agy-profile-dir.js";
import { scheduleQuickQuotaRefresh } from "../agy-acp/agy-quota-refresh.js";
import { acquireRotationCredential } from "../agy-acp/agy-rotation.js";
import { computeAgyPrefixFingerprint } from "../agy-acp/agy-prefix-fingerprint.js";
import { agySessionPool, type PooledAgyMatchCriteria, type PooledAgySession } from "../agy-acp/agy-session-pool.js";
import {
  discardKeptAgySession,
  discardMismatchedKeptAgySession,
  peekKeptAgySessionCredential,
  takeKeptAgySession
} from "../agy-acp/agy-session-resume.js";
import type { AgySessionSnapshot } from "../agy-acp/agy-session-snapshots.js";
import type { ServerRunState } from "./bootstrap.js";

const AGY_CONNECT_TIMEOUT_MS = 60_000;
const AGY_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
// The worker's bridge server runs in standard mode, where these tools are MCP tools of their own.
const AGY_DIRECT_TOOL_NAMES = listDirectMeowbertToolNames("standard");

function logAgy(message: string, input: StartAgyRuntimeInput, meta?: Record<string, unknown>): void {
  console.info(`[agy-acp] ${message}`, { runId: input.run.job.runId, taskId: input.taskId, ...meta });
}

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
  /** Report a missing session to the run, which then clears its context window, instead of sending the conversation to a new one. */
  rolloverOnSessionLoss: boolean;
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
    ownedTail: pooled.ownedTail,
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

function hydrateProfile(lease: AgyAccountLease | null, options: HydrateAgyProfileOptions): Promise<HydratedAgyProfile> {
  return lease ? hydrateAgyProfileById(lease.credentialId, options) : hydrateSelectedAgyProfile(options);
}

// Rebuilds the kept session's profile at its old path, with its conversation back in place. Returns
// null when that cannot be done, or when the account in use is not the session's.
async function hydrateKeptSession(
  input: StartAgyRuntimeInput,
  lease: AgyAccountLease | null,
  options: HydrateAgyProfileOptions,
  kept: AgySessionSnapshot
): Promise<{ profile: HydratedAgyProfile; resume: AgyResumeTarget } | null> {
  let profile: HydratedAgyProfile;
  try {
    profile = await hydrateProfile(lease, { ...options, reuseRootDir: kept.profileRootDir });
  } catch (error) {
    logAgy("Could not rebuild the kept Antigravity profile; starting a fresh session", input, {
      error: error instanceof Error ? error.message : String(error)
    });
    return null;
  }
  if (profile.credentialId !== kept.credentialId) {
    logAgy("Kept Antigravity session belongs to another account; starting a fresh session", input);
    await profile.cleanupAndSync();
    return null;
  }
  try {
    const restored = await restoreAgyConversation(profile.homeDir, kept.acpSessionId, kept.conversationArchive);
    if (!restored) {
      logAgy("Could not place the kept Antigravity conversation; starting a fresh session", input);
      await profile.cleanupAndSync();
      return null;
    }
  } catch (error) {
    logAgy("Could not restore the kept Antigravity conversation; starting a fresh session", input, {
      error: error instanceof Error ? error.message : String(error)
    });
    await profile.cleanupAndSync();
    return null;
  }
  return {
    profile,
    resume: { acpSessionId: kept.acpSessionId, previousInputLength: kept.lastInputLength, ownedTail: kept.ownedTail }
  };
}

async function startFreshRuntime(
  parts: RuntimeParts,
  criteria: PooledAgyMatchCriteria,
  kept: AgySessionSnapshot | null
): Promise<ActiveAgyRuntime> {
  const { input, session, bridgeHost, lease } = parts;
  const profileOptions = { taskId: input.taskId, webSearch: input.webSearch };
  const reopened = kept ? await hydrateKeptSession(input, lease, profileOptions, kept) : null;
  if (kept && !reopened && input.rolloverOnSessionLoss) {
    throw new StatefulSessionLostError("The kept Antigravity session could not be put back in place.");
  }
  const profile = reopened?.profile ?? await hydrateProfile(lease, profileOptions);
  const handoff = bridgeHost.registry.register({ runId: input.registrationId, taskId: input.taskId, mode: "sandbox", session });
  const systemPromptAppend = typeof input.requestBody.instructions === "string"
    && input.requestBody.instructions.trim()
    ? input.requestBody.instructions.trim()
    : null;
  const driver = new AgyAcpDriver({
    profile,
    bridgeHost,
    bridgeSession: session,
    sessionCode: handoff.sessionCode,
    webSearch: input.webSearch,
    agyModel: criteria.agyModel,
    agyThinkingLevel: criteria.agyThinkingLevel,
    systemPromptAppend,
    ...(reopened ? { resume: { ...reopened.resume, required: input.rolloverOnSessionLoss } } : {}),
    keepAliveOnComplete: true,
    onUsage: input.onUsage,
    onRequestSamples: input.onRequestSamples,
    onLog: (message, meta) => logAgy(message, input, meta)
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

function throwSessionLost(input: StartAgyRuntimeInput, parkedSession: string, keptSession: string): never {
  logAgy("No ACP session holds the conversation; handing it back to the run to roll over", input, {
    parkedSession,
    keptSession,
    inputItems: input.currentInputLength
  });
  throw new StatefulSessionLostError(
    `No Antigravity session holds this conversation (parked: ${parkedSession}; kept: ${keptSession}).`
  );
}

// Finds the account holding a matching session, or fails before touching rotation when a rollover
// request already has no matching parked or kept session.
async function resolvePreferredSessionCredential(
  input: StartAgyRuntimeInput,
  criteria: PooledAgyMatchCriteria
): Promise<string | null> {
  const retrying = input.avoidCredentialIds.size > 0;
  if (retrying) {
    if (input.rolloverOnSessionLoss) {
      await discardKeptAgySession(input.taskId);
      throwSessionLost(input, "retrying after a failed session", "retrying after a failed session");
    }
    return null;
  }
  const preferred = agySessionPool.peekCredentialId(input.taskId, criteria)
    ?? await peekKeptAgySessionCredential(input.taskId, criteria);
  if (preferred !== null || !input.rolloverOnSessionLoss) return preferred;
  const parkedMiss = agySessionPool.evictMismatched(input.taskId, criteria);
  const keptMiss = parkedMiss !== null ? await discardMismatchedKeptAgySession(input.taskId, criteria) : null;
  if (parkedMiss !== null && keptMiss !== null) throwSessionLost(input, parkedMiss, keptMiss);
  return agySessionPool.peekCredentialId(input.taskId, criteria)
    ?? await peekKeptAgySessionCredential(input.taskId, criteria);
}

async function buildRuntime(input: StartAgyRuntimeInput, criteria: PooledAgyMatchCriteria, lease: AgyAccountLease | null) {
  // Under smart rotation this worker's parked sessions on the old account must not outlive a switch.
  if (lease?.switchedAccount) agySessionPool.evictOtherAccounts(lease.credentialId);
  const bridgeHost = await ensureWorkerBridgeHost();
  const task = input.run.snapshot.task;
  const deliverEndingChatText = input.completionMode === "default"
    && !task.parent_task_id
    && !task.read_only
    && task.workflow_type !== "long_horizon";
  const session = new BridgeSession({
    connectTimeoutMs: AGY_CONNECT_TIMEOUT_MS,
    idleTimeoutMs: AGY_IDLE_TIMEOUT_MS,
    promptOptions: {
      allowStagedMediaRead: true,
      allowNativeFileViewing: input.run.job.executionTarget?.kind !== "local",
      allowNativeWebTools: input.webSearch,
      completionMode: input.completionMode,
      directToolNames: AGY_DIRECT_TOOL_NAMES,
      deliverEndingChatText
    }
  });
  const prefixFingerprint = computeAgyPrefixFingerprint(input.requestBody, input.currentInputLength);
  const parts: RuntimeParts = { input, session, bridgeHost, lease, prefixFingerprint };
  const retrying = input.avoidCredentialIds.size > 0;
  const accountCriteria = { ...criteria, ...(lease ? { credentialId: lease.credentialId } : {}) };
  const taken = retrying
    ? { session: null, missReason: "retrying after a failed session" }
    : agySessionPool.take(input.taskId, accountCriteria);
  if (taken.session) {
    logAgy("Continuing on the task's parked ACP session", input, { newItems: input.currentInputLength - taken.session.lastInputLength });
    return resumePooledRuntime(parts, taken.session);
  }
  // A session kept from before is used once: a retry starts clean, so the kept one is dropped.
  const kept = retrying
    ? { snapshot: null, missReason: "retrying after a failed session" }
    : await takeKeptAgySession(input.taskId, accountCriteria);
  if (retrying) await discardKeptAgySession(input.taskId);
  if (!kept.snapshot && input.rolloverOnSessionLoss) {
    throwSessionLost(input, taken.missReason, kept.missReason);
  }
  logAgy(kept.snapshot ? "Reopening the task's kept ACP session" : "Starting a fresh ACP session", input, {
    parkedSession: taken.missReason,
    ...(kept.snapshot ? {} : { keptSession: kept.missReason }),
    inputItems: input.currentInputLength
  });
  return startFreshRuntime(parts, criteria, kept.snapshot);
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
  const preferCredentialId = await resolvePreferredSessionCredential(input, criteria);
  const lease = await acquireRotationCredential({
    model: agyConfig.agyModel,
    preferCredentialId,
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
      void scheduleQuickQuotaRefresh(runtime.credentialId).catch(() => undefined);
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
          ownedTail: runtime.session.getOwnedTail(),
          ...(input.priority ? { priority: true } : {})
        }, input.ttlMs);
      } else {
        console.warn("[agy-acp] ACP session did not go idle in time to park; stopping it", {
          taskId: input.taskId,
          runId: input.runId,
          waitMs: input.gracefulPromptWaitMs,
          alive: runtime.driver.isAlive()
        });
        await runtime.driver.stop({ gracefulPromptWaitMs: 0 });
      }
    } catch (error) {
      logDriverError("parking", input.runId, error);
    } finally {
      await runtime.lease?.release();
      void scheduleQuickQuotaRefresh(runtime.credentialId).catch(() => undefined);
    }
  })();
  agySessionPool.trackPendingPark(input.taskId, parkPromise);
  return parkPromise;
}
