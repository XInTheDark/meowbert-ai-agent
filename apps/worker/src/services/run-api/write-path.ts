import { createHash } from "node:crypto";
import type { RunApiCallRequest, RunApiErrorBody, RunApiMethod } from "@meowbert/shared";
import type { AppendRunMessageInput, RunCompletion, RunFailure } from "@meowbert/run-executor/agent/ports/run-control";
import type { RunFinishedOutcome } from "@meowbert/run-executor/agent/ports/run-environment";
import { RUN_API_CALL_HANDLERS } from "./call-handlers.js";
import { RunApiFailure } from "./failure.js";
import { abortModelOperation } from "./model-operations.js";
import { errorReply, storedReply, type RunApiReply } from "./replies.js";
import type { RunApiSession } from "./sessions.js";
import { SWARM_RUN_ENDING_METHODS } from "./swarm-calls.js";
import type { RunApiStores, StoredOperationResponse } from "./stores.js";

function hashRequest(method: string, request: RunApiCallRequest): string {
  const { operationId: _operationId, ...rest } = request;
  return createHash("sha256").update(JSON.stringify({ method, rest })).digest("hex");
}

// Writes check the epoch in the database too: another worker may have claimed the run since.
export async function assertCurrentEpoch(stores: RunApiStores, session: RunApiSession): Promise<void> {
  if (await stores.leases.currentEpoch(session.runId) !== session.epoch) {
    throw new RunApiFailure("lease_lost", "This run was claimed again.");
  }
}

// An append must continue the run's branch: onto its last message, or onto messages the control
// plane added after it. Anything else would fork the conversation.
async function assertExtendsBranch(stores: RunApiStores, session: RunApiSession, request: RunApiCallRequest): Promise<void> {
  const expected = request.expectedLeafId ?? (request.args[0] as AppendRunMessageInput | undefined)?.parentMessageId ?? null;
  if (expected === session.leafMessageId) return;
  if (expected !== null && await stores.messages.isAncestor({ taskId: session.taskId, ancestorId: session.leafMessageId, messageId: expected })) return;
  throw new RunApiFailure("leaf_moved", "The conversation moved on since this message was written.", session.leafMessageId);
}

function defaultSessionRetention(session: RunApiSession): RunFinishedOutcome["sessionRetention"] {
  if (
    session.jobMode === "compact_only"
    || session.swarm?.context.lane?.kind === "check"
    || session.swarm?.job.mode === "compact_only"
  ) {
    return "discard";
  }
  return undefined;
}

function resolveRunFinishedOutcome(session: RunApiSession, method: RunApiMethod, request: RunApiCallRequest): RunFinishedOutcome {
  if (method === "control.releaseForStorage") {
    return { status: "cancelled", message: "This device released its claim to wait for storage." };
  }
  if (method === "control.fail") {
    const failure = request.args[0] as Partial<RunFailure> | undefined;
    return {
      status: "failed",
      ...(typeof failure?.errorMessage === "string" && failure.errorMessage.trim() ? { message: failure.errorMessage } : {})
    };
  }
  if (method === "swarm.park") {
    return { status: "completed", sessionRetention: "priority" };
  }
  if (method === "swarm.finishLane") {
    const input = request.args[0] as { status?: unknown } | undefined;
    if (input?.status === "failed") return { status: "failed" };
    const sessionRetention = defaultSessionRetention(session);
    return { status: "completed", ...(sessionRetention ? { sessionRetention } : {}) };
  }
  const completion = request.args[0] as Partial<RunCompletion> | undefined;
  if (completion?.kind === "status") {
    if (completion.status === "cancelled") return { status: "cancelled" };
    if (completion.status === "failed") return { status: "failed" };
  }
  const sessionRetention = defaultSessionRetention(session);
  return { status: "completed", ...(sessionRetention ? { sessionRetention } : {}) };
}

function notifyRunFinished(session: RunApiSession, outcome: RunFinishedOutcome): void {
  void Promise.resolve(session.onRunFinished?.(outcome)).catch(() => undefined);
}

async function applyWrite(stores: RunApiStores, session: RunApiSession, method: RunApiMethod, request: RunApiCallRequest): Promise<unknown> {
  if (session.finishedAt !== null) throw new RunApiFailure("lease_lost", "This run has ended; only retries of completed operations are available.");
  if (method === "control.releaseForStorage") {
    if (!session.holder.startsWith("device:")) throw new RunApiFailure("invalid_request", "Only a device claim can wait for storage.");
    if (!await stores.leases.releaseForStorage({ runId: session.runId, epoch: session.epoch })) {
      throw new RunApiFailure("lease_lost", "This storage-wait claim has ended.");
    }
    const shouldNotify = session.finishedAt === null;
    session.finishedAt ??= Date.now();
    session.storageWait = true;
    abortModelOperation(session);
    if (shouldNotify) notifyRunFinished(session, resolveRunFinishedOutcome(session, method, request));
    return { pending: true };
  }
  if (method === "control.appendMessage") await assertExtendsBranch(stores, session, request);
  if (method === "control.emitEvent" && typeof request.seq === "number") {
    // A late duplicate of an event already published is dropped, so events stay in order.
    if (request.seq <= session.lastEventSeq) return null;
    session.lastEventSeq = request.seq;
  }
  const result = await RUN_API_CALL_HANDLERS[method as Exclude<RunApiMethod, "control.heartbeat" | "control.releaseForStorage">](session, request.args);
  if (method === "control.appendMessage") session.leafMessageId = result as string;
  if (method === "control.selectBranch") session.leafMessageId = request.args[0] as string;
  const swarmRunEnded = (SWARM_RUN_ENDING_METHODS as readonly string[]).includes(method)
    && (result as { refused?: string } | null)?.refused === undefined;
  if (method === "control.complete" || method === "control.fail" || swarmRunEnded) {
    const shouldNotify = session.finishedAt === null;
    session.finishedAt ??= Date.now();
    abortModelOperation(session);
    const outcome = resolveRunFinishedOutcome(session, method, request);
    try {
      await stores.leases.release({ runId: session.runId, epoch: session.epoch });
    } finally {
      if (shouldNotify) notifyRunFinished(session, outcome);
    }
  }
  return result;
}

// A write runs at most once per operation id: a retry gets the first attempt's response, or
// "outcome unknown" when that attempt never finished.
export async function applyDedupedWrite(
  stores: RunApiStores,
  session: RunApiSession,
  method: RunApiMethod,
  request: RunApiCallRequest
): Promise<RunApiReply> {
  if (session.finishedAt === null) await assertCurrentEpoch(stores, session);
  const begun = await stores.operations.begin({ runId: session.runId, operationId: request.operationId, requestHash: hashRequest(method, request) });
  if (begun.state === "done") return storedReply(begun.response);
  if (begun.state === "conflict") throw new RunApiFailure("operation_conflict", "This operation id was used for a different request.");
  if (begun.state === "pending") throw new RunApiFailure("outcome_unknown", "An earlier attempt of this call never finished; its outcome is unknown.");
  let response: StoredOperationResponse;
  try {
    response = { ok: true, result: (await applyWrite(stores, session, method, request)) ?? null };
  } catch (error) {
    const reply = errorReply(error);
    response = { ok: false, status: reply.status, error: (reply.body as RunApiErrorBody).error };
  }
  await stores.operations.finish({ runId: session.runId, operationId: request.operationId, response });
  return storedReply(response);
}
