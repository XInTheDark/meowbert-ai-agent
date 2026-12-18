import { describe, expect, it, vi } from "vitest";
import type { BrowserWindow, WebContents } from "electron";
import { TAB_COMMAND_CHANNEL, createMainWindowTabs } from "./main-window-tabs";
import { routeFromAppUrl } from "./tab-links";

function fakeWindow() {
  const webContents = { send: vi.fn() } as unknown as WebContents & { send: ReturnType<typeof vi.fn> };
  return { webContents, close: vi.fn(), isDestroyed: () => false } as unknown as BrowserWindow & { close: ReturnType<typeof vi.fn> };
}

describe("main window tabs", () => {
  it("closes a tab while the page reports several, and the window otherwise", () => {
    const main = fakeWindow();
    const tabs = createMainWindowTabs(() => main);

    tabs.closeTabOrWindow(main);
    expect(main.close).toHaveBeenCalledTimes(1);

    tabs.report(main.webContents, { count: 3 });
    tabs.closeTabOrWindow(main);
    expect(main.webContents.send).toHaveBeenCalledWith(TAB_COMMAND_CHANNEL, { type: "close" });
    expect(main.close).toHaveBeenCalledTimes(1);

    // After a reload the page has not reported its tabs yet.
    tabs.forget();
    tabs.closeTabOrWindow(main);
    expect(main.close).toHaveBeenCalledTimes(2);
  });

  it("ignores tab counts from other windows and closes those windows directly", () => {
    const main = fakeWindow();
    const quickAgent = fakeWindow();
    const tabs = createMainWindowTabs(() => main);

    tabs.report(quickAgent.webContents, { count: 4 });
    tabs.closeTabOrWindow(main);
    expect(main.close).toHaveBeenCalledTimes(1);

    tabs.report(main.webContents, { count: 2 });
    tabs.closeTabOrWindow(quickAgent);
    expect(quickAgent.close).toHaveBeenCalledTimes(1);
  });
});

describe("routeFromAppUrl", () => {
  it("reads router links from the hash and plain workspace paths from the path", () => {
    expect(routeFromAppUrl("file:///Applications/Meowbert.app/renderer/index.html#/app/ws/projects/p/tasks/t?x=1"))
      .toBe("/app/ws/projects/p/tasks/t?x=1");
    expect(routeFromAppUrl("http://localhost:5173/#/app/ws/files")).toBe("/app/ws/files");
    expect(routeFromAppUrl("file:///app/ws/projects/p/tasks/t")).toBe("/app/ws/projects/p/tasks/t");
  });

  it("leaves other app URLs alone", () => {
    expect(routeFromAppUrl("file:///Applications/Meowbert.app/renderer/index.html")).toBeNull();
    expect(routeFromAppUrl("not a url")).toBeNull();
  });
});
