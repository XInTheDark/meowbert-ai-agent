import { randomUUID } from "node:crypto";
import type { Response } from "openai/resources/responses/responses";
import {
  BRIDGE_CONNECT_TIMEOUT_MS,
  BRIDGE_IDLE_TIMEOUT_MS,
  type BridgeSessionStatus
} from "@meowbert/shared";
import { getAbortError } from "../lib/abort-signal.js";
import {
  buildSyntheticBridgeResponse,
  extractToolResultsFromRequestDelta,
  normalizeBridgeTools,
  type BridgeMcpToolDefinition,
  type BridgeMcpToolResult,
  type BridgePromptOptions
} from "./bridge-mcp-translation.js";
import {
  bridgePromptToolResult,
  buildFollowUpBridgePromptParts,
  buildInitialBridgePromptParts,
  type BridgeFollowUpSlice,
  type BridgeOwnedTail,
  type BridgePromptParts
} from "./bridge-prompt.js";

export class BridgeSessionError extends Error {
  constructor(
    readonly code: "bridge_parked" | "bridge_cancelled",
    message: string
  ) {
    super(message);
    this.name = "BridgeSessionError";
  }
}

interface QueuedToolCall {
  callId: string;
  name: string;
  argumentsJson: string;
  resolve: (result: BridgeMcpToolResult) => void;
}

/** What the harness answered a model turn request with: tool calls, or the plain text it ended on. */
interface HarnessTurn {
  calls: QueuedToolCall[];
  text: string;
}

interface PendingTurnWaiter {
  resolve: (turn: HarnessTurn) => void;
  reject: (error: Error) => void;
}

interface RequestWaiter {
  resolve: (body: Record<string, unknown>) => void;
  reject: (error: Error) => void;
}

export type BridgePromptClaim =
  | { ok: true; parts: BridgePromptParts }
  | { ok: false; error: string };

export interface BridgeSessionOptions {
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  coalesceWindowMs?: number;
  promptOptions?: BridgePromptOptions;
  onStatusChange?: (status: BridgeSessionStatus, detail?: { message?: string }) => void;
}

const DEFAULT_COALESCE_WINDOW_MS = 15;
const START_BOOTSTRAP_WAIT_MS = 30_000;
// How long a handed-back turn waits for the run to ask for another turn or to end.
const HAND_BACK_WAIT_MS = 5 * 60_000;
const IMMEDIATE_FLUSH_TOOLS = new Set(["final_response", "submit", "submit_response", "submit_review", "wait", "stop_task", "send_message"]);

function errorToolResult(text: string): BridgeMcpToolResult {
  return { isError: true, content: [{ type: "text", text }] };
}

export class BridgeSession {
  private status: BridgeSessionStatus = "waiting_for_start";
  private latestRequestBody: Record<string, unknown> | null = null;
  private lastInputLength = 0;
  private pendingInFlightCalls = new Map<string, QueuedToolCall>();
  private queuedIncomingCalls: QueuedToolCall[] = [];
  private turnWaiter: PendingTurnWaiter | null = null;
  private requestWaiters: RequestWaiter[] = [];
  private ownedTail: BridgeOwnedTail = { callIds: [], hasText: false };
  private activeTimer: NodeJS.Timeout | null = null;
  private coalesceTimer: NodeJS.Timeout | null = null;
  private closedReason: string | null = null;
  private readonly connectTimeoutMs: number;
  private readonly idleTimeoutMs: number;
  private readonly coalesceWindowMs: number;
  private readonly promptOptions?: BridgePromptOptions;
  private readonly onStatusChange?: BridgeSessionOptions["onStatusChange"];
  connectedAt: string | null = null;
  lastActivityAt: string | null = null;

  constructor(options: BridgeSessionOptions = {}) {
    this.connectTimeoutMs = options.connectTimeoutMs ?? BRIDGE_CONNECT_TIMEOUT_MS;
    this.idleTimeoutMs = options.idleTimeoutMs ?? BRIDGE_IDLE_TIMEOUT_MS;
    this.coalesceWindowMs = options.coalesceWindowMs ?? DEFAULT_COALESCE_WINDOW_MS;
    this.promptOptions = options.promptOptions;
    this.onStatusChange = options.onStatusChange;
  }

  getStatus(): BridgeSessionStatus {
    return this.status;
  }

  /** The calls and text of the latest response, which the harness produced itself. */
  getOwnedTail(): BridgeOwnedTail {
    return this.ownedTail;
  }

  private setStatus(next: BridgeSessionStatus, message?: string): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(next, message ? { message } : undefined);
  }

  private clearTimers(): void {
    if (this.activeTimer) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
  }

  private isClosed(): boolean {
    return this.status === "completed" || this.status === "parked" || this.status === "cancelled";
  }

  private flushQueuedCallsToWaiter(): void {
    if (!this.turnWaiter || this.queuedIncomingCalls.length === 0) return;
    if (this.coalesceTimer) {
      clearTimeout(this.coalesceTimer);
      this.coalesceTimer = null;
    }
    const waiter = this.turnWaiter;
    this.turnWaiter = null;
    waiter.resolve({ calls: this.queuedIncomingCalls.splice(0, this.queuedIncomingCalls.length), text: "" });
  }

  private scheduleTurnFlush(immediate = false): void {
    if (!this.turnWaiter || this.queuedIncomingCalls.length === 0) return;
    if (immediate || this.coalesceWindowMs <= 0) {
      this.flushQueuedCallsToWaiter();
      return;
    }
    if (this.coalesceTimer) return;
    this.coalesceTimer = setTimeout(() => {
      this.coalesceTimer = null;
      this.flushQueuedCallsToWaiter();
    }, this.coalesceWindowMs);
  }

  private resolveInFlightFromRequest(body: Record<string, unknown>): void {
    if (this.pendingInFlightCalls.size === 0) return;
    const inputItems = Array.isArray(body.input) ? body.input : [];
    const callIds = [...this.pendingInFlightCalls.keys()];
    const results = extractToolResultsFromRequestDelta(inputItems, this.lastInputLength, callIds);
    for (const [callId, call] of this.pendingInFlightCalls.entries()) {
      const result = results.get(callId) ?? { content: [{ type: "text", text: "Tool completed." }] };
      call.resolve(result);
    }
    this.pendingInFlightCalls.clear();
  }

  private waitForHarnessTurn(signal?: AbortSignal): Promise<HarnessTurn> {
    if (this.isClosed()) {
      const err = this.status === "cancelled"
        ? new Error("TASK_CANCELLED")
        : new BridgeSessionError("bridge_parked", this.closedReason ?? "Bridge session ended.");
      return Promise.reject(err);
    }
    if (this.queuedIncomingCalls.length > 0) {
      return Promise.resolve({ calls: this.queuedIncomingCalls.splice(0, this.queuedIncomingCalls.length), text: "" });
    }

    return new Promise<HarnessTurn>((resolve, reject) => {
      const cleanup = () => {
        this.clearTimers();
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (this.turnWaiter) this.turnWaiter = null;
        cleanup();
        reject(getAbortError(signal) ?? new Error("TASK_CANCELLED"));
      };
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener("abort", onAbort, { once: true });

      const timeoutMs = this.status === "connected" ? this.idleTimeoutMs : this.connectTimeoutMs;
      this.activeTimer = setTimeout(() => {
        if (this.turnWaiter) this.turnWaiter = null;
        cleanup();
        const reason = this.status === "connected"
          ? "Bridge session paused after inactivity without a final response. Send a follow-up message to continue."
          : "Bridge session timed out waiting for an external harness to connect. Send a follow-up message to retry.";
        this.park(reason);
        reject(new BridgeSessionError("bridge_parked", reason));
      }, timeoutMs);

      this.turnWaiter = {
        resolve: (turn) => { cleanup(); resolve(turn); },
        reject: (err) => { cleanup(); reject(err); }
      };
    });
  }

  async handleModelTurn(body: Record<string, unknown>, signal?: AbortSignal): Promise<Response> {
    this.resolveInFlightFromRequest(body);
    this.latestRequestBody = body;
    this.lastInputLength = Array.isArray(body.input) ? body.input.length : 0;

    for (const waiter of this.requestWaiters.splice(0, this.requestWaiters.length)) waiter.resolve(body);

    const turn = await this.waitForHarnessTurn(signal);
    for (const call of turn.calls) {
      this.pendingInFlightCalls.set(call.callId, call);
    }
    this.ownedTail = { callIds: turn.calls.map((call) => call.callId), hasText: turn.text.length > 0 };
    return buildSyntheticBridgeResponse(`bridge_resp_${randomUUID()}`, turn.calls, turn.text);
  }

  private waitForNextRequest(timeoutMs: number, timeoutMessage: string): Promise<Record<string, unknown>> {
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const waiter: RequestWaiter = {
        resolve: (body) => { clearTimeout(timer); resolve(body); },
        reject: (error) => { clearTimeout(timer); reject(error); }
      };
      const timer = setTimeout(() => {
        this.requestWaiters = this.requestWaiters.filter((entry) => entry !== waiter);
        reject(new Error(timeoutMessage));
      }, timeoutMs);
      this.requestWaiters.push(waiter);
    });
  }

  private rejectRequestWaiters(error: Error): void {
    for (const waiter of this.requestWaiters.splice(0, this.requestWaiters.length)) waiter.reject(error);
  }

  /**
   * Claims the session for a harness and returns the prompt to give it: the whole request, or with
   * `followUp` only what a harness session that already holds the earlier request has not seen.
   */
  async claimPrompt(followUp?: BridgeFollowUpSlice): Promise<BridgePromptClaim> {
    if (this.status === "cancelled") {
      return { ok: false, error: "RUN_CANCELLED: This Meowbert run was cancelled." };
    }
    if (this.status === "completed" || this.status === "parked") {
      return { ok: false, error: this.closedReason ?? "This Meowbert bridge session is no longer active." };
    }
    let body: Record<string, unknown>;
    try {
      body = this.latestRequestBody ?? await this.waitForNextRequest(
        START_BOOTSTRAP_WAIT_MS,
        "Meowbert run is still initializing; retry meowbert_start in a moment."
      );
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    const now = new Date().toISOString();
    this.lastActivityAt = now;
    if (this.status === "waiting_for_start") {
      this.connectedAt = now;
      this.setStatus("connected");
      if (this.turnWaiter) {
        if (this.activeTimer) clearTimeout(this.activeTimer);
        this.activeTimer = setTimeout(() => {
          const reason = "Bridge session paused after inactivity without a final response. Send a follow-up message to continue.";
          this.park(reason);
        }, this.idleTimeoutMs);
      }
    }
    return {
      ok: true,
      parts: followUp
        ? buildFollowUpBridgePromptParts(body, followUp)
        : buildInitialBridgePromptParts(body, this.promptOptions)
    };
  }

  /** `meowbert_start`: the whole request as one tool result. */
  async claimStart(): Promise<BridgeMcpToolResult> {
    const claim = await this.claimPrompt();
    return claim.ok ? bridgePromptToolResult(claim.parts) : errorToolResult(claim.error);
  }

  /**
   * Answers the waiting model turn with the plain text the harness ended on in place of a tool
   * call, as a model that replies without calling a tool does. Resolves with what the run sends
   * next, or null when the run ends there.
   */
  async handBackTurn(text: string): Promise<BridgePromptParts | null> {
    if (this.isClosed() || !this.turnWaiter) return null;
    const answer = text.trim();
    const previousInputLength = this.lastInputLength;
    const nextRequest = this.waitForNextRequest(HAND_BACK_WAIT_MS, "The Meowbert run did not continue after a plain-text turn.");
    const waiter = this.turnWaiter;
    this.turnWaiter = null;
    waiter.resolve({ calls: [], text: answer });
    try {
      const body = await nextRequest;
      return buildFollowUpBridgePromptParts(body, {
        previousInputLength,
        ownedTail: { callIds: [], hasText: answer.length > 0 }
      });
    } catch {
      return null;
    }
  }

  listAvailableTools(): BridgeMcpToolDefinition[] {
    if (!this.latestRequestBody) return [];
    return normalizeBridgeTools(this.latestRequestBody.tools);
  }

  invokeTool(name: string, args: Record<string, unknown>): Promise<BridgeMcpToolResult> {
    if (this.status === "cancelled") {
      return Promise.resolve(errorToolResult("RUN_CANCELLED: Stop working immediately."));
    }
    if (this.status === "completed" || this.status === "parked") {
      return Promise.resolve(errorToolResult(this.closedReason ?? "This Meowbert bridge session has ended. Stop here."));
    }
    if (this.status === "waiting_for_start") {
      return Promise.resolve(errorToolResult("Call `meowbert_start` with this session_code before invoking Meowbert tools."));
    }
    this.lastActivityAt = new Date().toISOString();
    const callId = `bridge_call_${randomUUID()}`;
    const argumentsJson = JSON.stringify(args ?? {});
    return new Promise<BridgeMcpToolResult>((resolve) => {
      this.queuedIncomingCalls.push({ callId, name, argumentsJson, resolve });
      this.scheduleTurnFlush(IMMEDIATE_FLUSH_TOOLS.has(name));
    });
  }

  private resolveAllPendingCalls(result: BridgeMcpToolResult): void {
    for (const call of this.pendingInFlightCalls.values()) call.resolve(result);
    this.pendingInFlightCalls.clear();
    for (const call of this.queuedIncomingCalls.splice(0, this.queuedIncomingCalls.length)) call.resolve(result);
  }

  park(reason: string): void {
    if (this.isClosed()) return;
    this.closedReason = reason;
    this.clearTimers();
    this.setStatus("parked", reason);
    const err = new BridgeSessionError("bridge_parked", reason);
    if (this.turnWaiter) {
      const waiter = this.turnWaiter;
      this.turnWaiter = null;
      waiter.reject(err);
    }
    this.rejectRequestWaiters(err);
    this.resolveAllPendingCalls(errorToolResult(reason));
  }

  fail(reason: string): void {
    if (this.isClosed()) return;
    this.closedReason = reason;
    this.clearTimers();
    this.setStatus("completed", reason);
    const err = new Error(reason);
    if (this.turnWaiter) {
      const waiter = this.turnWaiter;
      this.turnWaiter = null;
      waiter.reject(err);
    }
    this.rejectRequestWaiters(err);
    this.resolveAllPendingCalls(errorToolResult(reason));
  }

  cancel(reason = "RUN_CANCELLED: Stop working immediately."): void {
    if (this.isClosed()) return;
    this.closedReason = reason;
    this.clearTimers();
    this.setStatus("cancelled", reason);
    const err = new Error("TASK_CANCELLED");
    if (this.turnWaiter) {
      const waiter = this.turnWaiter;
      this.turnWaiter = null;
      waiter.reject(err);
    }
    this.rejectRequestWaiters(err);
    this.resolveAllPendingCalls(errorToolResult(reason));
  }

  onRunEnded(outcome: { status: "completed" | "parked" | "failed" | "cancelled"; message?: string }): void {
    this.clearTimers();
    if (outcome.status === "cancelled") {
      this.cancel(outcome.message);
      return;
    }
    if (outcome.status === "parked") {
      this.park(outcome.message ?? "Bridge session paused.");
      return;
    }
    const finalMessage = outcome.message ?? (outcome.status === "completed"
      ? "Meowbert run finalized. Reply briefly (e.g. \"Done.\") without calling any tools to end this turn."
      : "Meowbert run ended with an error.");
    if (!this.isClosed()) {
      this.closedReason = finalMessage;
      this.setStatus("completed", finalMessage);
    }
    this.rejectRequestWaiters(new Error(finalMessage));
    this.resolveAllPendingCalls({
      isError: outcome.status === "failed",
      content: [{ type: "text", text: finalMessage }]
    });
  }
}
