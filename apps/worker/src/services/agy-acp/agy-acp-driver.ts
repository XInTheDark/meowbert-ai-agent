import fs from "node:fs/promises";
import path from "node:path";
import type { ModelUsageCounts } from "@meowbert/shared";
import type {
  BridgeFollowUpSlice,
  BridgeOwnedTail,
  BridgePromptParts,
  BridgeSession
} from "@meowbert/run-executor/bridge/index";
import { AcpJsonRpcClient } from "./acp-jsonrpc-client.js";
import { archiveAgyConversation } from "./agy-conversation-archive.js";
import { createAgyConversationUsageSource, resolveAgyConversationDbPath } from "./agy-conversation-store.js";
import { prepareAgySessionPrompt } from "./agy-prompt-budget.js";
import { AgyPromptUsageReporter, type AgyRequestSampleBatch } from "./agy-prompt-usage-reporter.js";
import {
  decideAcpPermission,
  extractAgyTierMeta,
  isConfigOptionCurrentValue,
  matchConfigOptionValue,
  parseAgyUsageCounts,
  type AcpPermissionRequestParams
} from "./agy-acp-protocol.js";
import {
  AGY_BRIDGE_MCP_SERVER_NAME,
  getAllowedAgyBridgeToolNames,
  type WorkerBridgeHost
} from "./agy-bridge-host.js";
import { buildBridgeMcpConfigJson, type HydratedAgyProfile } from "./agy-profile-dir.js";
import { AgyTurnText } from "./agy-turn-text.js";
import { AgyTurnWatchdog } from "./agy-turn-watchdog.js";

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000;
const DEFAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_HARD_TURN_TIMEOUT_MS = 30 * 60 * 1000;
const CANCEL_ESCALATION_TIMEOUT_MS = 10_000;
// How many times in a row a prompt may end without a completion tool before the session is given up.
const MAX_PLAIN_TEXT_TURNS = 2;

/** A closed session to reopen with ACP session/resume, and how much of the conversation it holds. */
export interface AgyResumeTarget {
  acpSessionId: string;
  previousInputLength: number;
  ownedTail: BridgeOwnedTail;
  /** Fail the session when agy refuses to reopen it, instead of sending the conversation to a new one. */
  required?: boolean;
}

/** What a stopped session leaves behind for reopening it later. */
export interface AgyClosedSession {
  acpSessionId: string;
  profileRootDir: string;
  conversationArchive: Buffer;
}

export interface AgyAcpDriverOptions {
  command?: string;
  extraArgs?: string[];
  profile: HydratedAgyProfile;
  bridgeHost: WorkerBridgeHost;
  bridgeSession: BridgeSession;
  sessionCode: string;
  webSearch?: boolean;
  agyModel?: string | null;
  agyThinkingLevel?: string | null;
  /** Stable task instructions appended to Antigravity's system prompt instead of USER_INPUT. */
  systemPromptAppend?: string | null;
  handshakeTimeoutMs?: number;
  inactivityTimeoutMs?: number;
  hardTurnTimeoutMs?: number;
  maxPlainTextTurns?: number;
  maxPromptBytes?: number;
  /** Reopen this session; the profile must already hold its conversation. A new session starts if agy refuses, unless the target requires the reopen. */
  resume?: AgyResumeTarget;
  /** Keep the ACP subprocess open after a clean run so follow-ups can reuse the same session. */
  keepAliveOnComplete?: boolean;
  /** Called for each model request agy records, and for whatever a prompt total holds beyond those. */
  onUsage?: (counts: ModelUsageCounts) => Promise<void> | void;
  onRequestSamples?: (batch: AgyRequestSampleBatch) => Promise<void> | void;
  onLog?: (message: string, meta?: Record<string, unknown>) => void;
}

export interface AgyFollowUpTurnInput {
  bridgeSession: BridgeSession;
  previousInputLength: number;
  /** What this ACP session produced in its last response of the earlier run. */
  ownedTail?: BridgeOwnedTail;
  onUsage?: (counts: ModelUsageCounts) => Promise<void> | void;
  onRequestSamples?: (batch: AgyRequestSampleBatch) => Promise<void> | void;
}

// Thrown when a kept session cannot be reopened and cold replay is disallowed; not a credential fault.
class RequiredResumeRefusedError extends Error {}

/** The ACP session a turn runs on, and the part of the conversation it already holds, if any. */
interface ConnectedSession {
  sessionId: string;
  followUp?: BridgeFollowUpSlice;
}

export class AgyAcpDriver {
  private readonly options: AgyAcpDriverOptions;
  private readonly allowedTools: ReadonlySet<string>;
  private activeBridgeSession: BridgeSession;
  private readonly usageReporter: AgyPromptUsageReporter;
  private readonly watchdog: AgyTurnWatchdog;
  private readonly turnText = new AgyTurnText();
  private client: AcpJsonRpcClient | null = null;
  private acpSessionId: string | null = null;
  private tierName: string | null = null;
  private tierId: string | null = null;
  private latestContextUsage: { used: number; size: number } | null = null;
  private lastError: string | null = null;
  private stopped = false;
  private cleanupPromise: Promise<void> | null = null;
  private turnCancelled = false;
  private turnActive = false;
  private promptSawBridgeToolCall = false;
  private stagedPromptCount = 0;
  private unsubscribeToolActivity: (() => void) | null = null;
  private unregisterMediaDir: (() => void) | null = null;
  private onIdleExit: (() => void) | null = null;
  private cancelEscalationTimer: NodeJS.Timeout | null = null;
  private runPromise: Promise<void> | null = null;
  private keepConversation = false;
  private closedSession: AgyClosedSession | null = null;

  constructor(options: AgyAcpDriverOptions) {
    this.options = options;
    this.activeBridgeSession = options.bridgeSession;
    this.watchdog = new AgyTurnWatchdog({
      inactivityTimeoutMs: options.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS,
      hardTurnTimeoutMs: options.hardTurnTimeoutMs ?? DEFAULT_HARD_TURN_TIMEOUT_MS,
      onTimeout: (reason) => this.cancelTurn(reason)
    });
    this.usageReporter = new AgyPromptUsageReporter(options.profile.credentialId);
    this.usageReporter.setSink({ onUsage: options.onUsage, onRequestSamples: options.onRequestSamples });
    const allowed = new Set(getAllowedAgyBridgeToolNames());
    allowed.add("read_file");
    if (options.webSearch === true) {
      allowed.add("search_web");
      allowed.add("read_url_content");
    }
    this.allowedTools = allowed;
  }

  getLatestContextUsage(): { used: number; size: number } | null {
    return this.latestContextUsage;
  }

  isAlive(): boolean {
    return Boolean(!this.stopped && !this.cleanupPromise && this.acpSessionId && this.client && !this.client.isClosed());
  }

  setOnIdleExit(listener: (() => void) | null): void {
    this.onIdleExit = listener;
  }

  start(): Promise<void> {
    if (this.runPromise) return this.runPromise;
    this.runPromise = this.runTurn(() => this.connectSession());
    return this.runPromise;
  }

  runFollowUpTurn(input: AgyFollowUpTurnInput): Promise<void> {
    const sessionId = this.acpSessionId;
    if (!this.isAlive() || !sessionId) {
      input.bridgeSession.fail("Antigravity ACP session is no longer alive.");
      return Promise.resolve();
    }
    this.onIdleExit = null;
    this.activeBridgeSession = input.bridgeSession;
    this.usageReporter.setSink({ onUsage: input.onUsage, onRequestSamples: input.onRequestSamples });
    this.turnCancelled = false;
    this.runPromise = this.runTurn(async () => ({
      sessionId,
      followUp: {
        previousInputLength: input.previousInputLength,
        ...(input.ownedTail ? { ownedTail: input.ownedTail } : {})
      }
    }));
    return this.runPromise;
  }

  private async waitForRunPromise(waitMs: number): Promise<void> {
    if (!this.runPromise || waitMs <= 0) return;
    let timer: NodeJS.Timeout | null = null;
    try {
      await Promise.race([
        this.runPromise.catch(() => undefined),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, waitMs);
          timer.unref?.();
        })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async waitForTurnIdle(waitMs: number): Promise<boolean> {
    await this.waitForRunPromise(waitMs);
    return !this.turnActive && this.isAlive();
  }

  async stop(options?: { gracefulPromptWaitMs?: number }): Promise<void> {
    const waitMs = options?.gracefulPromptWaitMs ?? 0;
    if (!this.stopped) await this.waitForRunPromise(waitMs);
    const promptRunning = this.turnActive;
    this.stopped = true;
    this.turnCancelled = true;
    this.onIdleExit = null;
    if (promptRunning && this.client && this.acpSessionId && !this.client.isClosed()) {
      this.client.notify("session/cancel", { sessionId: this.acpSessionId });
    }
    await this.cleanup();
  }

  /** Stops an idle session and returns what reopening it later needs, or null when it cannot be kept. */
  async stopForResume(): Promise<AgyClosedSession | null> {
    this.keepConversation = !this.turnActive && this.isAlive();
    await this.stop();
    return this.closedSession;
  }

  private cleanup(): Promise<void> {
    if (this.cleanupPromise) return this.cleanupPromise;
    this.cleanupPromise = (async () => {
      this.watchdog.stop();
      this.clearCancelEscalation();
      this.unsubscribeToolActivity?.();
      this.unsubscribeToolActivity = null;
      this.unregisterMediaDir?.();
      this.unregisterMediaDir = null;
      if (this.client) {
        await this.client.closeGracefully(this.acpSessionId).catch(() => undefined);
      }
      // The profile cleanup below removes agy's conversation store, so the last requests are read first.
      await this.usageReporter.close();
      await this.keepClosedSession();
      await this.options.profile.cleanupAndSync({
        tierName: this.tierName,
        tierId: this.tierId,
        lastError: this.lastError
      });
    })();
    return this.cleanupPromise;
  }

  private async keepClosedSession(): Promise<void> {
    if (!this.keepConversation || !this.acpSessionId) return;
    const archive = await archiveAgyConversation(this.options.profile.homeDir, this.acpSessionId).catch(() => null);
    if (!archive) return;
    this.closedSession = {
      acpSessionId: this.acpSessionId,
      profileRootDir: this.options.profile.rootDir,
      conversationArchive: archive
    };
  }

  private clearCancelEscalation(): void {
    if (this.cancelEscalationTimer) clearTimeout(this.cancelEscalationTimer);
    this.cancelEscalationTimer = null;
  }

  private log(message: string, meta?: Record<string, unknown>): void {
    this.options.onLog?.(message, meta);
  }

  /** Cancels the running prompt and fails the bridge session; agy is killed if it does not answer the cancel. */
  private cancelTurn(reason: string): void {
    if (this.turnCancelled) return;
    this.turnCancelled = true;
    this.lastError = reason;
    this.watchdog.stop();
    this.log(reason);
    if (this.client && this.acpSessionId && !this.client.isClosed()) {
      this.client.notify("session/cancel", { sessionId: this.acpSessionId });
    }
    this.cancelEscalationTimer = setTimeout(() => {
      this.client?.kill();
    }, CANCEL_ESCALATION_TIMEOUT_MS);
    this.activeBridgeSession.fail(reason);
  }

  private handleSessionUpdate(update: Record<string, unknown> | undefined): void {
    this.watchdog.noteActivity();
    if (!update) return;
    this.turnText.noteUpdate(update);
    if (update.sessionUpdate !== "usage_update") return;
    // agy sends usage_update after every model request, well before the prompt returns.
    this.usageReporter.noteRequestFinished();
    if (typeof update.used === "number" && Number.isFinite(update.used)) {
      const size = typeof update.size === "number" && Number.isFinite(update.size) ? update.size : 0;
      this.latestContextUsage = { used: Math.max(0, Math.floor(update.used)), size: Math.max(0, Math.floor(size)) };
    }
  }

  private spawnClient(): AcpJsonRpcClient {
    const command = this.options.command ?? (process.env.MEOWBERT_AGY_BIN?.trim() || "agy");
    const args = this.options.extraArgs ?? [
      "acp",
      "--process-per-session",
      "--agent", "mcp-only",
      "--add-dir", this.options.profile.mediaDir,
      "--include-default-customizations=false",
      "--dangerously-skip-permissions",
      "--disable-telemetry",
      "--log-file", this.options.profile.logFilePath
    ];
    return new AcpJsonRpcClient({
      command,
      args,
      cwd: this.options.profile.cwdDir,
      env: {
        ...process.env,
        HOME: this.options.profile.homeDir,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true",
        AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "1"
      },
      onRequest: async (request) => this.handleAgentRequest(request.method, request.params),
      onNotification: (notification) => {
        if (notification.method !== "session/update") return;
        this.handleSessionUpdate((notification.params as { update?: Record<string, unknown> } | undefined)?.update);
      },
      onUnexpectedExit: (error) => {
        if (this.stopped) return;
        if (this.turnActive) {
          this.activeBridgeSession.fail(error.message);
        } else {
          this.onIdleExit?.();
        }
      }
    });
  }

  // Reopens the kept session when there is one, and starts a new one when there is not or agy refuses.
  private async openSession(timeoutMs: number): Promise<{ result: Record<string, unknown>; resumed: boolean }> {
    const antigravityMeta: Record<string, unknown> = {
      eagerMcpServers: [AGY_BRIDGE_MCP_SERVER_NAME]
    };
    const systemPromptAppend = this.options.systemPromptAppend?.trim();
    if (systemPromptAppend) {
      antigravityMeta.systemPrompt = { append: systemPromptAppend };
    }
    const params = {
      cwd: this.options.profile.cwdDir,
      mcpServers: [],
      _meta: {
        antigravity: antigravityMeta
      }
    };
    const resume = this.options.resume;
    if (resume) {
      try {
        const result = await this.client!.request<Record<string, unknown>>(
          "session/resume",
          { sessionId: resume.acpSessionId, ...params },
          timeoutMs
        );
        return { result: { ...result, sessionId: resume.acpSessionId }, resumed: true };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        if (resume.required) throw new RequiredResumeRefusedError(`Antigravity could not reopen the kept session: ${reason}`);
        this.log("Could not resume the kept Antigravity session; starting a new one", { error: reason });
      }
    }
    return { result: await this.client!.request<Record<string, unknown>>("session/new", params, timeoutMs), resumed: false };
  }

  private async writeBridgeMcpConfig(): Promise<void> {
    const configDir = path.join(this.options.profile.homeDir, ".gemini", "config");
    await fs.mkdir(configDir, { recursive: true, mode: 0o700 });
    await fs.writeFile(
      path.join(configDir, "mcp_config.json"),
      buildBridgeMcpConfigJson({
        serverName: AGY_BRIDGE_MCP_SERVER_NAME,
        endpointUrl: this.options.bridgeHost.endpointUrl,
        bearerToken: this.options.bridgeHost.bearerToken,
        sessionCode: this.options.sessionCode,
        timeoutSeconds: -1
      }),
      { mode: 0o600 }
    );
  }

  private async connectSession(): Promise<ConnectedSession> {
    this.unsubscribeToolActivity = this.options.bridgeHost.onSessionToolActivity(
      this.options.sessionCode,
      (_toolName, phase) => {
        if (phase === "start") this.promptSawBridgeToolCall = true;
        this.watchdog.noteToolCall(phase);
      }
    );
    this.unregisterMediaDir = this.options.bridgeHost.registerSessionMediaDir(
      this.options.sessionCode,
      this.options.profile.mediaDir
    );
    await this.writeBridgeMcpConfig();
    this.client = this.spawnClient();

    const handshakeTimeout = this.options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
    await this.client.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "meowbert", version: "1.0.0" },
      clientCapabilities: {}
    }, handshakeTimeout);

    const { result, resumed } = await this.openSession(handshakeTimeout);
    const sessionId = typeof result.sessionId === "string" ? result.sessionId : null;
    if (!sessionId) throw new Error("Antigravity ACP did not return a sessionId.");
    this.acpSessionId = sessionId;
    const conversationDbPath = resolveAgyConversationDbPath(this.options.profile.homeDir, sessionId);
    const usageSource = conversationDbPath ? createAgyConversationUsageSource(conversationDbPath) : null;
    if (resumed && usageSource) await this.usageReporter.attachResumedSource(usageSource);
    else this.usageReporter.attachSource(usageSource);

    const tier = extractAgyTierMeta(result);
    this.tierName = tier.tierName;
    this.tierId = tier.tierId;

    await this.applyModelAndThinkingOptions(sessionId, result.configOptions, handshakeTimeout);
    const resume = resumed ? this.options.resume : undefined;
    this.log(resumed ? "Resumed the kept Antigravity session" : "Started a new Antigravity session");
    return {
      sessionId,
      ...(resume ? { followUp: { previousInputLength: resume.previousInputLength, ownedTail: resume.ownedTail } } : {})
    };
  }

  // One run's turn on this session: the first also connects it, a follow-up reuses it.
  private async runTurn(connect: () => Promise<ConnectedSession>): Promise<void> {
    this.turnActive = true;
    let clean = false;
    try {
      const { sessionId, followUp } = await connect();
      clean = await this.runClaimedTurn(sessionId, followUp);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!(error instanceof RequiredResumeRefusedError)) this.lastError = message;
      if (!this.stopped) this.activeBridgeSession.fail(message);
    } finally {
      this.watchdog.stop();
      this.clearCancelEscalation();
      this.turnActive = false;
    }
    if (!clean || !this.options.keepAliveOnComplete || this.stopped) {
      await this.cleanup();
    }
  }

  private async runClaimedTurn(sessionId: string, followUp?: BridgeFollowUpSlice): Promise<boolean> {
    const claim = await this.activeBridgeSession.claimPrompt(followUp);
    if (!claim.ok) {
      this.lastError = claim.error;
      if (!this.isBridgeTerminal()) this.activeBridgeSession.fail(claim.error);
      return false;
    }
    return this.drivePromptTurns(sessionId, await this.preparePromptText(claim.parts));
  }

  // Attachments are staged as files agy reads natively, and a prompt over agy's inline limit is trimmed.
  private async preparePromptText(parts: BridgePromptParts): Promise<string> {
    const effectiveParts = !parts.followUp && this.options.systemPromptAppend?.trim()
      ? { ...parts, instructions: null }
      : parts;
    const staged = await this.options.bridgeHost.stageResultMedia(this.options.sessionCode, { content: effectiveParts.media });
    const prepared = await prepareAgySessionPrompt({
      parts: effectiveParts,
      mediaPointers: staged.content.flatMap((block) => (block.type === "text" ? [block.text] : [])),
      mediaDir: this.options.profile.mediaDir,
      nextFileIndex: () => {
        this.stagedPromptCount += 1;
        return this.stagedPromptCount;
      },
      maxBytes: this.options.maxPromptBytes
    });
    if (prepared.trimmed) {
      this.log("Antigravity prompt was over the inline limit and was trimmed", { followUp: effectiveParts.followUp });
    }
    return prepared.promptText;
  }

  private async handleAgentRequest(method: string, params: unknown): Promise<unknown> {
    if (method !== "session/request_permission") {
      throw new Error(`Unsupported ACP client request: ${method}`);
    }
    const decision = decideAcpPermission({
      params: (params ?? {}) as AcpPermissionRequestParams,
      activeSessionId: this.acpSessionId,
      allowedToolNames: this.allowedTools,
      turnCancelled: this.turnCancelled
    });
    if (decision.shouldCancelTurn && this.acpSessionId) {
      this.cancelTurn("Denied disallowed Antigravity tool call without a reject option.");
    }
    return decision.response;
  }

  private async applyModelAndThinkingOptions(
    sessionId: string,
    initialConfigOptions: unknown,
    timeoutMs: number
  ): Promise<void> {
    let configOptions = initialConfigOptions;
    if (this.options.agyModel) {
      const matchedModel = matchConfigOptionValue(configOptions, "model", this.options.agyModel) ?? this.options.agyModel;
      if (!isConfigOptionCurrentValue(configOptions, "model", matchedModel)) {
        const updated = await this.client!.request<Record<string, unknown>>(
          "session/set_config_option",
          { sessionId, configId: "model", value: matchedModel },
          timeoutMs
        );
        if (updated?.configOptions) configOptions = updated.configOptions;
      }
    }

    if (this.options.agyThinkingLevel) {
      const matchedThought = matchConfigOptionValue(configOptions, "thought_level", this.options.agyThinkingLevel);
      if (matchedThought && !isConfigOptionCurrentValue(configOptions, "thought_level", matchedThought)) {
        await this.client!.request(
          "session/set_config_option",
          { sessionId, configId: "thought_level", value: matchedThought },
          timeoutMs
        );
      }
    }
  }

  private async sendPrompt(sessionId: string, promptText: string): Promise<string> {
    this.turnCancelled = false;
    this.promptSawBridgeToolCall = false;
    this.turnText.reset();
    this.watchdog.start();
    try {
      const result = await this.client!.request<Record<string, unknown>>("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: promptText }]
      });
      await this.usageReporter.finishPrompt(parseAgyUsageCounts(result?.usage));
      return typeof result?.stopReason === "string" ? result.stopReason : "unknown";
    } finally {
      this.watchdog.stop();
      this.clearCancelEscalation();
    }
  }

  private failTurn(message: string): false {
    this.lastError = message;
    this.activeBridgeSession.fail(message);
    return false;
  }

  // A prompt that ends without a completion tool is handed back to the run as a plain-text model
  // turn. The run treats it as it would any model's, and what it says next becomes the next prompt.
  private async drivePromptTurns(sessionId: string, initialPrompt: string): Promise<boolean> {
    const maxPlainTextTurns = this.options.maxPlainTextTurns ?? MAX_PLAIN_TEXT_TURNS;
    let promptText = initialPrompt;
    let consecutivePlainTextTurns = 0;

    for (;;) {
      if (this.stopped || this.turnCancelled) return false;
      if (this.isBridgeTerminal()) return this.activeBridgeSession.getStatus() === "completed";

      const stopReason = await this.sendPrompt(sessionId, promptText);
      if (this.promptSawBridgeToolCall) consecutivePlainTextTurns = 0;

      if (this.stopped || this.turnCancelled) return false;
      if (this.isBridgeTerminal()) return this.activeBridgeSession.getStatus() === "completed";
      if (stopReason === "cancelled") return this.failTurn("Antigravity ACP turn was cancelled.");
      if (consecutivePlainTextTurns >= maxPlainTextTurns) {
        return this.failTurn(`Antigravity ACP ended (${stopReason}) without finishing the Meowbert run.`);
      }
      consecutivePlainTextTurns += 1;

      const text = this.turnText.read();
      this.log("Antigravity ended its prompt without a completion tool; handing the turn back to the run", {
        stopReason,
        textChars: text.length
      });
      const next = await this.activeBridgeSession.handBackTurn(text);
      if (this.stopped || this.turnCancelled) return false;
      if (!next) {
        if (this.isBridgeTerminal()) return this.activeBridgeSession.getStatus() === "completed";
        return this.failTurn("The Meowbert run did not continue after Antigravity ended its turn.");
      }
      promptText = await this.preparePromptText(next);
    }
  }

  private isBridgeTerminal(): boolean {
    const status = this.activeBridgeSession.getStatus();
    return status === "completed" || status === "cancelled" || status === "parked";
  }
}
