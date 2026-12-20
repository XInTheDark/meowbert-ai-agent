import type { ModelUsageCounts } from "@meowbert/shared";
import type { BridgeCompletionMode, BridgeMcpToolResult, BridgeSession } from "@meowbert/run-executor/bridge/index";
import { AcpJsonRpcClient } from "./acp-jsonrpc-client.js";
import { createAgyConversationUsageSource, resolveAgyConversationDbPath } from "./agy-conversation-store.js";
import { prepareAgySessionPrompt } from "./agy-prompt-budget.js";
import { AgyPromptUsageReporter, type AgyRequestSampleBatch } from "./agy-prompt-usage-reporter.js";
import {
  buildAgyContinuationNudgePrompt,
  decideAcpPermission,
  extractAgyTierMeta,
  isConfigOptionCurrentValue,
  matchConfigOptionValue,
  parseAgyUsageCounts,
  terminalToolLabelForMode,
  type AcpPermissionRequestParams
} from "./agy-acp-protocol.js";
import {
  AGY_BRIDGE_MCP_SERVER_NAME,
  getAllowedAgyBridgeToolNames,
  type WorkerBridgeHost
} from "./agy-bridge-host.js";
import type { HydratedAgyProfile } from "./agy-profile-dir.js";

const DEFAULT_HANDSHAKE_TIMEOUT_MS = 30_000;
const DEFAULT_INACTIVITY_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_HARD_TURN_TIMEOUT_MS = 30 * 60 * 1000;
const CANCEL_ESCALATION_TIMEOUT_MS = 10_000;
const MAX_END_TURN_NUDGES = 2;

export interface AgyAcpDriverOptions {
  command?: string;
  extraArgs?: string[];
  profile: HydratedAgyProfile;
  bridgeHost: WorkerBridgeHost;
  bridgeSession: BridgeSession;
  sessionCode: string;
  webSearch?: boolean;
  completionMode?: BridgeCompletionMode;
  agyModel?: string | null;
  agyThinkingLevel?: string | null;
  handshakeTimeoutMs?: number;
  inactivityTimeoutMs?: number;
  hardTurnTimeoutMs?: number;
  maxEndTurnNudges?: number;
  maxPromptBytes?: number;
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
  completionMode?: BridgeCompletionMode;
  onUsage?: (counts: ModelUsageCounts) => Promise<void> | void;
  onRequestSamples?: (batch: AgyRequestSampleBatch) => Promise<void> | void;
}

function extractTextFromBridgeResult(result: BridgeMcpToolResult): string {
  return result.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text")
    .map((block) => block.text)
    .join("\n\n")
    .trim();
}

export class AgyAcpDriver {
  private readonly options: AgyAcpDriverOptions;
  private readonly allowedTools: ReadonlySet<string>;
  private activeBridgeSession: BridgeSession;
  private activeCompletionMode: BridgeCompletionMode;
  private readonly usageReporter: AgyPromptUsageReporter;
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
  private inFlightMcpCalls = 0;
  private stagedPromptCount = 0;
  private unsubscribeToolActivity: (() => void) | null = null;
  private unregisterMediaDir: (() => void) | null = null;
  private onIdleExit: (() => void) | null = null;
  private inactivityTimer: NodeJS.Timeout | null = null;
  private lastActivityAtMs = 0;
  private hardTurnTimer: NodeJS.Timeout | null = null;
  private cancelEscalationTimer: NodeJS.Timeout | null = null;
  private runPromise: Promise<void> | null = null;

  constructor(options: AgyAcpDriverOptions) {
    this.options = options;
    this.activeBridgeSession = options.bridgeSession;
    this.activeCompletionMode = options.completionMode ?? "default";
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

  setCompletionMode(mode: BridgeCompletionMode): void {
    this.activeCompletionMode = mode;
  }

  setOnIdleExit(listener: (() => void) | null): void {
    this.onIdleExit = listener;
  }

  start(): Promise<void> {
    if (this.runPromise) return this.runPromise;
    this.runPromise = this.executeInitial();
    return this.runPromise;
  }

  runFollowUpTurn(input: AgyFollowUpTurnInput): Promise<void> {
    if (!this.isAlive() || !this.acpSessionId) {
      const message = "Antigravity ACP session is no longer alive.";
      input.bridgeSession.fail(message);
      return Promise.resolve();
    }
    this.onIdleExit = null;
    this.activeBridgeSession = input.bridgeSession;
    this.activeCompletionMode = input.completionMode ?? "default";
    this.usageReporter.setSink({ onUsage: input.onUsage, onRequestSamples: input.onRequestSamples });
    this.turnCancelled = false;
    this.inFlightMcpCalls = 0;
    this.runPromise = this.executeTurn(this.acpSessionId, input.previousInputLength);
    return this.runPromise;
  }

  async waitForTurnIdle(waitMs: number): Promise<boolean> {
    if (this.runPromise && waitMs > 0) {
      await Promise.race([
        this.runPromise.catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, waitMs))
      ]);
    }
    return !this.turnActive && this.isAlive();
  }

  async stop(options?: { gracefulPromptWaitMs?: number }): Promise<void> {
    const waitMs = options?.gracefulPromptWaitMs ?? 0;
    if (waitMs > 0 && this.runPromise && !this.stopped) {
      await Promise.race([
        this.runPromise.catch(() => undefined),
        new Promise<void>((resolve) => setTimeout(resolve, waitMs))
      ]);
    }
    this.stopped = true;
    this.turnCancelled = true;
    this.onIdleExit = null;
    if (this.client && this.acpSessionId && !this.client.isClosed()) {
      this.client.notify("session/cancel", { sessionId: this.acpSessionId });
    }
    await this.cleanup();
  }

  private cleanup(): Promise<void> {
    if (this.cleanupPromise) return this.cleanupPromise;
    this.cleanupPromise = (async () => {
      this.clearTimers();
      this.unsubscribeToolActivity?.();
      this.unsubscribeToolActivity = null;
      this.unregisterMediaDir?.();
      this.unregisterMediaDir = null;
      if (this.client) {
        await this.client.closeGracefully(this.acpSessionId).catch(() => undefined);
      }
      // The profile cleanup below removes agy's conversation store, so the last requests are read first.
      await this.usageReporter.close();
      await this.options.profile.cleanupAndSync({
        tierName: this.tierName,
        tierId: this.tierId,
        lastError: this.lastError
      });
    })();
    return this.cleanupPromise;
  }

  private clearTimers(): void {
    if (this.inactivityTimer) { clearTimeout(this.inactivityTimer); this.inactivityTimer = null; }
    if (this.hardTurnTimer) { clearTimeout(this.hardTurnTimer); this.hardTurnTimer = null; }
    if (this.cancelEscalationTimer) { clearTimeout(this.cancelEscalationTimer); this.cancelEscalationTimer = null; }
  }

  private noteTurnActivity(): void {
    this.lastActivityAtMs = Date.now();
    if (!this.inactivityTimer) {
      this.scheduleInactivityWatchdog();
    }
  }

  private scheduleInactivityWatchdog(): void {
    if (this.stopped || !this.turnActive || !this.acpSessionId || this.inFlightMcpCalls > 0) return;
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    const timeoutMs = this.options.inactivityTimeoutMs ?? DEFAULT_INACTIVITY_TIMEOUT_MS;
    const elapsed = this.lastActivityAtMs > 0 ? Date.now() - this.lastActivityAtMs : 0;
    const remaining = Math.max(1, timeoutMs - elapsed);
    this.inactivityTimer = setTimeout(() => {
      this.inactivityTimer = null;
      if (this.stopped || !this.turnActive || !this.acpSessionId || this.inFlightMcpCalls > 0) return;
      const sinceLast = Date.now() - this.lastActivityAtMs;
      if (sinceLast < timeoutMs) {
        this.scheduleInactivityWatchdog();
        return;
      }
      this.triggerWatchdogCancel(`Antigravity ACP stalled with no activity for ${Math.round(timeoutMs / 1000)}s.`);
    }, remaining);
  }

  private resetInactivityWatchdog(): void {
    this.lastActivityAtMs = Date.now();
    this.scheduleInactivityWatchdog();
  }

  private handleBridgeToolActivity(phase: "start" | "end"): void {
    if (phase === "start") {
      this.inFlightMcpCalls += 1;
      if (this.inactivityTimer) {
        clearTimeout(this.inactivityTimer);
        this.inactivityTimer = null;
      }
      if (this.hardTurnTimer) {
        clearTimeout(this.hardTurnTimer);
        this.hardTurnTimer = null;
      }
      return;
    }
    this.inFlightMcpCalls = Math.max(0, this.inFlightMcpCalls - 1);
    if (this.inFlightMcpCalls === 0) {
      this.resetInactivityWatchdog();
      this.armHardTurnTimeout();
    }
  }

  private armHardTurnTimeout(): void {
    if (this.hardTurnTimer) {
      clearTimeout(this.hardTurnTimer);
      this.hardTurnTimer = null;
    }
    if (this.stopped || !this.turnActive || this.turnCancelled || this.inFlightMcpCalls > 0) return;
    const timeoutMs = this.options.hardTurnTimeoutMs ?? DEFAULT_HARD_TURN_TIMEOUT_MS;
    this.hardTurnTimer = setTimeout(() => {
      this.triggerWatchdogCancel(`Antigravity ACP turn exceeded hard limit of ${Math.round(timeoutMs / 1000)}s.`);
    }, timeoutMs);
  }

  private triggerWatchdogCancel(reason: string): void {
    if (this.turnCancelled) return;
    this.turnCancelled = true;
    this.lastError = reason;
    this.options.onLog?.(reason);
    if (this.client && this.acpSessionId && !this.client.isClosed()) {
      this.client.notify("session/cancel", { sessionId: this.acpSessionId });
    }
    this.cancelEscalationTimer = setTimeout(() => {
      this.client?.kill();
    }, CANCEL_ESCALATION_TIMEOUT_MS);
    this.activeBridgeSession.fail(reason);
  }

  private async connectSession(): Promise<string> {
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

    this.unsubscribeToolActivity = this.options.bridgeHost.onSessionToolActivity(
      this.options.sessionCode,
      (_toolName, phase) => this.handleBridgeToolActivity(phase)
    );
    this.unregisterMediaDir = this.options.bridgeHost.registerSessionMediaDir(
      this.options.sessionCode,
      this.options.profile.mediaDir
    );

    this.client = new AcpJsonRpcClient({
      command,
      args,
      cwd: this.options.profile.cwdDir,
      env: {
        ...process.env,
        HOME: this.options.profile.homeDir,
        AGY_CLI_DISABLE_AUTO_UPDATE: "true"
      },
      onRequest: async (request) => this.handleAgentRequest(request.method, request.params),
      onNotification: (notification) => {
        if (notification.method === "session/update") {
          this.noteTurnActivity();
          const update = (notification.params as { update?: Record<string, unknown> } | undefined)?.update;
          // agy sends usage_update after every model request, well before the prompt returns.
          if (update?.sessionUpdate === "usage_update") this.usageReporter.noteRequestFinished();
          if (update?.sessionUpdate === "usage_update" && typeof update.used === "number" && Number.isFinite(update.used)) {
            const size = typeof update.size === "number" && Number.isFinite(update.size) ? update.size : 0;
            this.latestContextUsage = { used: Math.max(0, Math.floor(update.used)), size: Math.max(0, Math.floor(size)) };
          }
        }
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

    const handshakeTimeout = this.options.handshakeTimeoutMs ?? DEFAULT_HANDSHAKE_TIMEOUT_MS;
    await this.client.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "meowbert", version: "1.0.0" },
      clientCapabilities: {}
    }, handshakeTimeout);

    const newSession = await this.client.request<Record<string, unknown>>("session/new", {
      cwd: this.options.profile.cwdDir,
      mcpServers: [{
        type: "http",
        name: AGY_BRIDGE_MCP_SERVER_NAME,
        url: this.options.bridgeHost.endpointUrl,
        headers: [
          { name: "Authorization", value: `Bearer ${this.options.bridgeHost.bearerToken}` },
          { name: "X-Meowbert-Session-Code", value: this.options.sessionCode }
        ]
      }]
    }, handshakeTimeout);

    const sessionId = typeof newSession.sessionId === "string" ? newSession.sessionId : null;
    if (!sessionId) throw new Error("Antigravity ACP session/new did not return a sessionId.");
    this.acpSessionId = sessionId;
    const conversationDbPath = resolveAgyConversationDbPath(this.options.profile.homeDir, sessionId);
    this.usageReporter.attachSource(conversationDbPath ? createAgyConversationUsageSource(conversationDbPath) : null);

    const tier = extractAgyTierMeta(newSession);
    this.tierName = tier.tierName;
    this.tierId = tier.tierId;

    await this.applyModelAndThinkingOptions(sessionId, newSession.configOptions, handshakeTimeout);
    return sessionId;
  }

  private async executeInitial(): Promise<void> {
    this.turnActive = true;
    let clean = false;
    try {
      const sessionId = await this.connectSession();
      clean = await this.runClaimedTurn(sessionId);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = message;
      if (!this.stopped) this.activeBridgeSession.fail(message);
      await this.cleanup();
      return;
    } finally {
      this.clearTimers();
      this.turnActive = false;
    }
    if (!clean || !this.options.keepAliveOnComplete || this.stopped) {
      await this.cleanup();
    }
  }

  private async executeTurn(sessionId: string, previousInputLength: number): Promise<void> {
    this.turnActive = true;
    let clean = false;
    try {
      clean = await this.runClaimedTurn(sessionId, previousInputLength);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.lastError = message;
      if (!this.stopped) this.activeBridgeSession.fail(message);
      await this.cleanup();
      return;
    } finally {
      this.clearTimers();
      this.turnActive = false;
    }
    if (!clean || !this.options.keepAliveOnComplete || this.stopped) {
      await this.cleanup();
    }
  }

  private async runClaimedTurn(sessionId: string, previousInputLength?: number): Promise<boolean> {
    const claimed = await this.activeBridgeSession.claimStart(
      typeof previousInputLength === "number" ? { previousInputLength } : undefined
    );
    if (claimed.isError) {
      const message = extractTextFromBridgeResult(claimed) || "Failed to start Meowbert bridge session.";
      this.lastError = message;
      if (!this.isBridgeTerminal()) {
        this.activeBridgeSession.fail(message);
      }
      return false;
    }
    const staged = this.options.bridgeHost.stageResultMedia
      ? await this.options.bridgeHost.stageResultMedia(this.options.sessionCode, claimed)
      : claimed;
    const prepared = await prepareAgySessionPrompt({
      stagedResult: staged,
      requestBody: this.activeBridgeSession.getLatestRequestBody?.() ?? null,
      promptOptions: this.activeBridgeSession.getPromptOptions?.(),
      previousInputLength,
      mediaDir: this.options.profile.mediaDir,
      nextFileIndex: () => {
        this.stagedPromptCount += 1;
        return this.stagedPromptCount;
      },
      maxBytes: this.options.maxPromptBytes
    });
    return this.drivePromptTurns(sessionId, prepared.promptText);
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
      this.triggerWatchdogCancel("Denied disallowed Antigravity tool call without a reject option.");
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

  private async drivePromptTurns(sessionId: string, initialPrompt: string): Promise<boolean> {
    const maxNudges = this.options.maxEndTurnNudges ?? MAX_END_TURN_NUDGES;
    let promptText = initialPrompt;

    for (let turn = 0; turn <= maxNudges; turn += 1) {
      if (this.stopped || this.turnCancelled) return false;
      if (this.isBridgeTerminal()) return this.activeBridgeSession.getStatus() === "completed";
      this.turnCancelled = false;
      this.resetInactivityWatchdog();
      this.armHardTurnTimeout();

      const result = await this.client!.request<Record<string, unknown>>("session/prompt", {
        sessionId,
        prompt: [{ type: "text", text: promptText }]
      });
      this.clearTimers();

      await this.usageReporter.finishPrompt(parseAgyUsageCounts(result?.usage));

      if (this.stopped || this.turnCancelled) return false;
      if (this.isBridgeTerminal()) return this.activeBridgeSession.getStatus() === "completed";
      const stopReason = typeof result?.stopReason === "string" ? result.stopReason : "unknown";
      if (stopReason === "cancelled") {
        const message = "Antigravity ACP turn was cancelled.";
        this.lastError = message;
        this.activeBridgeSession.fail(message);
        return false;
      }
      if (this.activeCompletionMode === "notes_only") {
        this.activeBridgeSession.completeWithNoTools();
        return true;
      }
      if (turn === maxNudges) {
        const terminalTool = terminalToolLabelForMode(this.activeCompletionMode);
        const message = `Antigravity ACP ended (${stopReason}) without calling ${terminalTool}.`;
        this.lastError = message;
        this.activeBridgeSession.fail(message);
        return false;
      }
      promptText = buildAgyContinuationNudgePrompt({
        webSearch: this.options.webSearch === true,
        completionMode: this.activeCompletionMode
      });
    }
    return false;
  }

  private isBridgeTerminal(): boolean {
    const status = this.activeBridgeSession.getStatus();
    return status === "completed" || status === "cancelled" || status === "parked";
  }
}
