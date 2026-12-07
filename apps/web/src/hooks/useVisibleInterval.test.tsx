/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useVisibleInterval } from "./useVisibleInterval";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let visibility: DocumentVisibilityState = "visible";
let root: Root;
let container: HTMLDivElement;

function Poller(props: { tick: () => unknown; intervalMs: number | null }) {
  useVisibleInterval(props.tick, props.intervalMs);
  return null;
}

function setVisibility(next: DocumentVisibilityState): void {
  visibility = next;
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  visibility = "visible";
});

describe("useVisibleInterval", () => {
  it("polls while visible, pauses while hidden and catches up once when shown again", async () => {
    const tick = vi.fn();
    act(() => root.render(<Poller tick={tick} intervalMs={1_000} />));
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(tick).toHaveBeenCalledTimes(3);

    setVisibility("hidden");
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(tick).toHaveBeenCalledTimes(3);

    await act(async () => { setVisibility("visible"); });
    expect(tick).toHaveBeenCalledTimes(4);
  });

  it("never overlaps a slow tick and stops when the interval is cleared", async () => {
    let finish: () => void = () => undefined;
    const tick = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    act(() => root.render(<Poller tick={tick} intervalMs={1_000} />));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(tick).toHaveBeenCalledTimes(1);

    await act(async () => { finish(); });
    act(() => root.render(<Poller tick={tick} intervalMs={null} />));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
    expect(tick).toHaveBeenCalledTimes(1);
  });
});
