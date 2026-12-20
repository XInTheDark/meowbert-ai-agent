// @vitest-environment jsdom

import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DesktopTabCommand } from "@meowbert/shared";
import type { PlatformAdapter } from "../platform";
import { DesktopTabHost } from "./DesktopTabHost";
import { DesktopTabStrip } from "./DesktopTabStrip";
import { DesktopTabsProvider } from "./DesktopTabsProvider";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function clearLocalStorage(): void {
  try {
    window.localStorage?.clear?.();
  } catch {
    // Node without --localstorage-file exposes a throwing localStorage getter.
  }
}

const runningEffects = new Set<string>();
const effectStarts = new Map<string, number>();

// A page with its own state and a running effect, standing in for a task page and its live stream.
function Page(props: { name: string; next?: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    runningEffects.add(props.name);
    effectStarts.set(props.name, (effectStarts.get(props.name) ?? 0) + 1);
    return () => { runningEffects.delete(props.name); };
  }, [props.name]);
  return (
    <div data-page={props.name}>
      <button type="button" onClick={() => setCount((value) => value + 1)}>{`${props.name}:${count}`}</button>
      {props.next ? <Link to={`../${props.next}`} relative="path">next</Link> : null}
    </div>
  );
}

const PAGES = (
  <>
    <Route path="a" element={<Page name="a" />} />
    <Route path="b" element={<Page name="b" next="c" />} />
    <Route path="c" element={<Page name="c" />} />
  </>
);

function Workspace() {
  const workspaceId = useParams().workspaceId ?? "";
  return (
    <main className="product-shell">
      <DesktopTabStrip workspaceId={workspaceId} />
      <div className="main-column">
        <DesktopTabHost workspaceId={workspaceId} routes={PAGES} />
      </div>
    </main>
  );
}

describe("desktop tabs", () => {
  let container: HTMLDivElement;
  let root: Root;
  let sendCommand: (command: DesktopTabCommand) => void;
  const reportTabsState = vi.fn();

  beforeEach(() => {
    clearLocalStorage();
    runningEffects.clear();
    effectStarts.clear();
    reportTabsState.mockClear();
    const platform = {
      onTabCommand: (callback: (command: DesktopTabCommand) => void) => {
        sendCommand = callback;
        return () => undefined;
      },
      reportTabsState
    } as unknown as PlatformAdapter;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => root.render(
      <MemoryRouter initialEntries={["/app/ws/a"]}>
        <DesktopTabsProvider enabled serverId="server" platform={platform} onTabLimit={() => undefined}>
          <Routes>
            <Route path="/app/:workspaceId/*" element={<Workspace />} />
          </Routes>
        </DesktopTabsProvider>
      </MemoryRouter>
    ));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    clearLocalStorage();
  });

  const page = (name: string) => container.querySelector<HTMLElement>(`[data-page="${name}"]`);
  const isShown = (name: string) => page(name) !== null && page(name)!.style.display !== "none";
  const click = (element: Element | null) => act(() => (element as HTMLElement).click());

  it("keeps a hidden tab's state while stopping its effects, and gives each tab its own history", () => {
    expect(container.querySelector(".desktop-tab-strip")).toBeNull();
    click(page("a")!.querySelector("button"));
    expect(page("a")!.textContent).toContain("a:1");

    act(() => sendCommand({ type: "open", route: "/app/ws/b", background: false }));
    expect(container.querySelectorAll('[role="tab"]')).toHaveLength(2);
    expect(isShown("b")).toBe(true);
    expect(isShown("a")).toBe(false);
    expect(page("a")!.textContent).toContain("a:1");
    expect(runningEffects.has("a")).toBe(false);
    expect(reportTabsState).toHaveBeenLastCalledWith({ count: 2 });

    // A link inside the second tab, then Back, stay in that tab.
    click(page("b")!.querySelector("a"));
    expect(isShown("c")).toBe(true);
    act(() => sendCommand({ type: "back" }));
    expect(isShown("b")).toBe(true);
    expect(page("c")).toBeNull();
    expect(isShown("a")).toBe(false);

    click(container.querySelectorAll('[role="tab"]')[0]);
    expect(isShown("a")).toBe(true);
    expect(page("a")!.textContent).toContain("a:1");
    expect(runningEffects.has("a")).toBe(true);
    expect(effectStarts.get("a")).toBe(2);
  });

  it("closes the selected tab and shows its neighbour", () => {
    act(() => sendCommand({ type: "open", route: "/app/ws/b", background: true }));
    expect(isShown("a")).toBe(true);
    // A tab opened in the background does not load until it is selected.
    expect(page("b")).toBeNull();

    act(() => sendCommand({ type: "next" }));
    expect(isShown("b")).toBe(true);
    act(() => sendCommand({ type: "close" }));
    expect(isShown("a")).toBe(true);
    expect(page("b")).toBeNull();
    expect(container.querySelector(".desktop-tab-strip")).toBeNull();
  });
});
