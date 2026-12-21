export interface AgyTurnWatchdogOptions {
  inactivityTimeoutMs: number;
  hardTurnTimeoutMs: number;
  /** Called when a prompt stalls or runs past its hard limit. */
  onTimeout: (reason: string) => void;
}

/**
 * Watches one ACP prompt at a time for two failures: agy going silent, and a model step that never
 * ends. Neither limit runs while Meowbert is executing a tool call, which can take as long as it needs.
 */
export class AgyTurnWatchdog {
  private active = false;
  private inFlightToolCalls = 0;
  private lastActivityAtMs = 0;
  private inactivityTimer: NodeJS.Timeout | null = null;
  private hardLimitTimer: NodeJS.Timeout | null = null;

  constructor(private readonly options: AgyTurnWatchdogOptions) {}

  /** A prompt was sent: watch it until `stop`. */
  start(): void {
    this.active = true;
    this.inFlightToolCalls = 0;
    this.lastActivityAtMs = Date.now();
    this.scheduleInactivityCheck();
    this.armHardLimit();
  }

  stop(): void {
    this.active = false;
    this.clearTimers();
  }

  /** agy reported progress on the prompt. */
  noteActivity(): void {
    this.lastActivityAtMs = Date.now();
    if (!this.inactivityTimer) this.scheduleInactivityCheck();
  }

  noteToolCall(phase: "start" | "end"): void {
    if (phase === "start") {
      this.inFlightToolCalls += 1;
      this.clearTimers();
      return;
    }
    this.inFlightToolCalls = Math.max(0, this.inFlightToolCalls - 1);
    if (this.inFlightToolCalls === 0) {
      this.lastActivityAtMs = Date.now();
      this.scheduleInactivityCheck();
      this.armHardLimit();
    }
  }

  private isWatching(): boolean {
    return this.active && this.inFlightToolCalls === 0;
  }

  private clearTimers(): void {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    if (this.hardLimitTimer) clearTimeout(this.hardLimitTimer);
    this.inactivityTimer = null;
    this.hardLimitTimer = null;
  }

  private scheduleInactivityCheck(): void {
    if (this.inactivityTimer) clearTimeout(this.inactivityTimer);
    this.inactivityTimer = null;
    if (!this.isWatching()) return;
    const timeoutMs = this.options.inactivityTimeoutMs;
    const remaining = Math.max(1, timeoutMs - (Date.now() - this.lastActivityAtMs));
    this.inactivityTimer = setTimeout(() => {
      this.inactivityTimer = null;
      if (!this.isWatching()) return;
      if (Date.now() - this.lastActivityAtMs < timeoutMs) {
        this.scheduleInactivityCheck();
        return;
      }
      this.options.onTimeout(`Antigravity ACP stalled with no activity for ${Math.round(timeoutMs / 1000)}s.`);
    }, remaining);
  }

  // Armed again after every tool call, so the limit covers one model step, not the whole prompt.
  private armHardLimit(): void {
    if (this.hardLimitTimer) clearTimeout(this.hardLimitTimer);
    this.hardLimitTimer = null;
    if (!this.isWatching()) return;
    const timeoutMs = this.options.hardTurnTimeoutMs;
    this.hardLimitTimer = setTimeout(() => {
      this.hardLimitTimer = null;
      this.options.onTimeout(`Antigravity ACP turn exceeded hard limit of ${Math.round(timeoutMs / 1000)}s.`);
    }, timeoutMs);
  }
}
