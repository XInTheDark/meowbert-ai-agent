import { describe, expect, it } from "vitest";
import { activeTab, createTab, currentRoute, type TabSet } from "./tabModel";
import { EMPTY_TABS_STATE, syncTabsWithLocation, type RouterNavigationType, type TabsState } from "./tabLocationSync";

const SERVER = "server";
const KEY = "server:ws";

function savedTabs(): TabSet {
  const tabs = [createTab("/app/ws/projects/p/tasks/t1", "Fix login"), createTab("/app/ws/files")];
  return { tabs, activeTabId: tabs[0].id, recentTabIds: [tabs[0].id], closedTabs: [] };
}

function sync(state: TabsState, route: string, navigationType: RouterNavigationType, saved: TabSet | null = null) {
  return syncTabsWithLocation({ state, route, navigationType, serverId: SERVER, loadSaved: () => saved });
}

describe("syncTabsWithLocation", () => {
  it("brings back saved tabs on the app's home redirect and shows the saved selected tab", () => {
    const result = sync(EMPTY_TABS_STATE, "/app/ws/projects", "REPLACE", savedTabs());
    expect(result.redirectTo).toBe("/app/ws/projects/p/tasks/t1");
    expect(result.state.sets[KEY].tabs).toHaveLength(2);
  });

  it("selects the saved tab that already shows the page, as after a reload", () => {
    const result = sync(EMPTY_TABS_STATE, "/app/ws/files", "POP", savedTabs());
    expect(result.redirectTo).toBeNull();
    expect(currentRoute(activeTab(result.state.sets[KEY]))).toBe("/app/ws/files");
  });

  it("opens a page the user went to in the saved selected tab instead of redirecting", () => {
    const result = sync(EMPTY_TABS_STATE, "/app/ws/memory", "PUSH", savedTabs());
    expect(result.redirectTo).toBeNull();
    const set = result.state.sets[KEY];
    expect(set.tabs).toHaveLength(2);
    expect(currentRoute(activeTab(set))).toBe("/app/ws/memory");
  });

  it("records page changes in the selected tab and ignores pages outside a workspace", () => {
    let state = sync(EMPTY_TABS_STATE, "/app/ws/projects", "REPLACE").state;
    state = sync(state, "/app/ws/files", "PUSH").state;
    state = sync(state, "/app/ws/files?q=x", "REPLACE").state;
    const tab = activeTab(state.sets[KEY]);
    expect(tab.history).toEqual(["/app/ws/projects", "/app/ws/files?q=x"]);

    const outside = sync(state, "/desktop/preferences", "PUSH").state;
    expect(outside.currentKey).toBeNull();
    expect(outside.sets[KEY]).toBe(state.sets[KEY]);
  });

  it("keeps each workspace's tabs apart", () => {
    let state = sync(EMPTY_TABS_STATE, "/app/ws/projects", "REPLACE").state;
    state = sync(state, "/app/other/projects", "PUSH").state;
    expect(state.currentKey).toBe("server:other");
    state = sync(state, "/app/ws/files", "PUSH").state;
    expect(activeTab(state.sets[KEY]).history).toEqual(["/app/ws/projects", "/app/ws/files"]);
    expect(Object.keys(state.sets)).toHaveLength(2);
  });
});
