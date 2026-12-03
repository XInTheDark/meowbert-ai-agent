// The server pings every 20 seconds. Two missed pings mean the connection died without closing,
// which is what a laptop sleep or a network change leaves behind.
const SILENCE_LIMIT_MS = 50_000;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 60_000;

export interface LiveEventStreamOptions {
  // Called for every connection, because stream tickets are short-lived.
  resolveUrl: () => Promise<string>;
  listeners: Record<string, (data: string) => void>;
  onOpen?: () => void;
}

// Keeps an event stream connected until the returned function is called.
export function openLiveEventStream(options: LiveEventStreamOptions): () => void {
  let closed = false;
  let source: EventSource | null = null;
  let attempt = 0;
  let retryDelayMs = FIRST_RETRY_MS;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  // Only set once a ping arrives, since an older server never sends one.
  let lastPingAt: number | null = null;

  const clearTimers = (): void => {
    if (retryTimer) clearTimeout(retryTimer);
    if (silenceTimer) clearTimeout(silenceTimer);
    retryTimer = null;
    silenceTimer = null;
  };

  const dropSource = (): void => {
    clearTimers();
    source?.close();
    source = null;
    lastPingAt = null;
  };

  const scheduleRetry = (): void => {
    if (closed || retryTimer) return;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, retryDelayMs);
    retryDelayMs = Math.min(MAX_RETRY_MS, retryDelayMs * 2);
  };

  const reconnectNow = (): void => {
    dropSource();
    retryDelayMs = FIRST_RETRY_MS;
    void connect();
  };

  const notePing = (): void => {
    lastPingAt = Date.now();
    if (silenceTimer) clearTimeout(silenceTimer);
    silenceTimer = setTimeout(reconnectNow, SILENCE_LIMIT_MS);
  };

  const attach = (next: EventSource): void => {
    next.addEventListener("open", () => {
      if (source !== next) return;
      retryDelayMs = FIRST_RETRY_MS;
      options.onOpen?.();
    });
    next.addEventListener("ping", () => {
      if (source === next) notePing();
    });
    next.addEventListener("error", (event) => {
      // A server event may itself be named "error"; only a plain event means the connection failed.
      if (source !== next || event instanceof MessageEvent) return;
      dropSource();
      scheduleRetry();
    });
    for (const [name, listener] of Object.entries(options.listeners)) {
      next.addEventListener(name, (event) => {
        if (source === next) listener((event as MessageEvent).data);
      });
    }
  };

  async function connect(): Promise<void> {
    const current = ++attempt;
    try {
      const url = await options.resolveUrl();
      if (closed || current !== attempt) return;
      source = new EventSource(url, { withCredentials: false });
      attach(source);
    } catch {
      if (current === attempt) scheduleRetry();
    }
  }

  // Timers pause while a device sleeps, so check again the moment the page is back in use.
  const recover = (): void => {
    if (document.visibilityState === "hidden") return;
    const silent = lastPingAt !== null && Date.now() - lastPingAt > SILENCE_LIMIT_MS;
    if (silent || retryTimer) reconnectNow();
  };
  document.addEventListener("visibilitychange", recover);
  window.addEventListener("online", recover);

  void connect();

  return () => {
    closed = true;
    document.removeEventListener("visibilitychange", recover);
    window.removeEventListener("online", recover);
    dropSource();
  };
}
