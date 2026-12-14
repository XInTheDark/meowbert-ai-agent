/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVITY_PHASE_ATTRIBUTE, ACTIVITY_TICK_MS, useActivityClock } from "./useActivityClock";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let visibility: DocumentVisibilityState = "visible";
let root: Root;

function Indicator() {
  useActivityClock();
  return null;
}

function Indicators(props: { count: number }) {
  return <>{Array.from({ length: props.count }, (_, index) => <Indicator key={index} />)}</>;
}

function readPhase(): string | null {
  return document.documentElement.getAttribute(ACTIVITY_PHASE_ATTRIBUTE);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  root = createRoot(document.createElement("div"));
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  visibility = "visible";
});

describe("useActivityClock", () => {
  it("steps one shared phase however many indicators are mounted", () => {
    const setAttribute = vi.spyOn(document.documentElement, "setAttribute");
    act(() => root.render(<Indicators count={25} />));

    act(() => { vi.advanceTimersByTime(ACTIVITY_TICK_MS * 4); });

    const phaseWrites = setAttribute.mock.calls.filter(([name]) => name === ACTIVITY_PHASE_ATTRIBUTE);
    expect(phaseWrites).toHaveLength(4);
  });

  it("keeps running until the last indicator unmounts, then stops", () => {
    act(() => root.render(<Indicators count={2} />));
    act(() => root.render(<Indicators count={1} />));
    const before = readPhase();
    act(() => { vi.advanceTimersByTime(ACTIVITY_TICK_MS); });
    expect(readPhase()).not.toBe(before);

    act(() => root.render(<Indicators count={0} />));
    const stopped = readPhase();
    act(() => { vi.advanceTimersByTime(ACTIVITY_TICK_MS * 10); });
    expect(readPhase()).toBe(stopped);
    expect(vi.getTimerCount()).toBe(0);

    act(() => root.render(<Indicators count={1} />));
    act(() => { vi.advanceTimersByTime(ACTIVITY_TICK_MS); });
    expect(readPhase()).not.toBe(stopped);
  });

  it("does not step while the page is hidden", () => {
    act(() => root.render(<Indicators count={1} />));
    visibility = "hidden";
    const before = readPhase();
    act(() => { vi.advanceTimersByTime(ACTIVITY_TICK_MS * 10); });
    expect(readPhase()).toBe(before);
  });
});
