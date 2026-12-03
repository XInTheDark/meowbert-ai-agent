/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openLiveEventStream } from "./liveEventStream";

class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close(): void { this.closed = true; }
  fail(): void { this.dispatchEvent(new Event("error")); }
  emit(name: string, data = "{}"): void { this.dispatchEvent(new MessageEvent(name, { data })); }
}

let close: (() => void) | null = null;
const latest = () => FakeEventSource.opened.at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.opened = [];
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => {
  close?.();
  close = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function start(listeners: Record<string, (data: string) => void> = {}, onOpen?: () => void) {
  let ticket = 0;
  close = openLiveEventStream({ resolveUrl: async () => `/stream?ticket=${++ticket}`, listeners, onOpen });
  await vi.advanceTimersByTimeAsync(0);
}

it("reconnects with a new ticket when pings stop, and ignores the dead connection", async () => {
  const received: string[] = [];
  await start({ update: (data) => received.push(data) });
  const dead = latest();
  dead.emit("ping");
  await vi.advanceTimersByTimeAsync(49_000);
  expect(FakeEventSource.opened).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2_000);
  expect(dead.closed).toBe(true);
  expect(latest().url).toBe("/stream?ticket=2");
  dead.emit("update", "stale");
  latest().emit("update", "fresh");
  expect(received).toEqual(["fresh"]);
});

it("stays connected to a server that never pings", async () => {
  await start();
  await vi.advanceTimersByTimeAsync(10 * 60_000);
  expect(FakeEventSource.opened).toHaveLength(1);
});

it("retries at once when the network returns instead of waiting out the delay", async () => {
  await start();
  for (const delay of [1_000, 2_000, 4_000]) {
    latest().fail();
    await vi.advanceTimersByTimeAsync(delay);
  }
  latest().fail();
  const before = FakeEventSource.opened.length;
  window.dispatchEvent(new Event("online"));
  await vi.advanceTimersByTimeAsync(0);
  expect(FakeEventSource.opened).toHaveLength(before + 1);
});

it("opens nothing more once closed", async () => {
  await start();
  latest().fail();
  close?.();
  await vi.advanceTimersByTimeAsync(120_000);
  expect(FakeEventSource.opened).toHaveLength(1);
});

it("delivers a server event named error without dropping the connection", async () => {
  const received: string[] = [];
  await start({ error: (data) => received.push(data) });
  latest().emit("error", "task failed");
  expect(received).toEqual(["task failed"]);
  expect(latest().closed).toBe(false);
});
