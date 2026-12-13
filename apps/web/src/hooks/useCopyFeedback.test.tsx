/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCopyFeedback } from "./useCopyFeedback";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLDivElement;
let latest: ReturnType<typeof useCopyFeedback>;

function Probe() {
  latest = useCopyFeedback(1000);
  return null;
}

function setClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  root = createRoot(container);
  act(() => root.render(<Probe />));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

describe("useCopyFeedback", () => {
  it("reports a successful copy and clears the flag after the delay", async () => {
    const writeText = vi.fn(async () => undefined);
    setClipboard(writeText);
    await act(() => latest.copy("hello"));
    expect(writeText).toHaveBeenCalledWith("hello");
    expect(latest.copied).toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    expect(latest.copied).toBe(false);
  });

  it("does not report a copy that every method refused", async () => {
    setClipboard(async () => { throw new Error("denied"); });
    document.execCommand = vi.fn(() => false);
    await act(() => latest.copy("hello"));
    expect(latest.copied).toBe(false);
  });
});
