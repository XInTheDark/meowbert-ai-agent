import { describe, expect, it } from "vitest";
import {
  MAX_LOADED_TABS, MAX_TABS, activateTab, activeTab, closeTab, createTabSet, currentRoute, loadedTabIds, moveTab,
  openTab, recordNavigation, reopenClosedTab, stepHistory, type TabSet
} from "./tabModel";

function routes(set: TabSet): string[] {
  return set.tabs.map(currentRoute);
}

function withTabs(...pages: string[]): TabSet {
  let set = createTabSet(pages[0]);
  for (const page of pages.slice(1)) set = openTab(set, page, { activate: true, placement: "end" })!;
  return set;
}

describe("tab history", () => {
  it("keeps back and forward inside the selected tab", () => {
    let set = withTabs("/app/ws/a", "/app/ws/b");
    set = recordNavigation(set, "/app/ws/b2", "push");

    set = stepHistory(set, -1)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/b");
    expect(stepHistory(set, -1)).toBeNull();

    set = stepHistory(set, 1)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/b2");
    expect(routes(set)).toEqual(["/app/ws/a", "/app/ws/b2"]);
  });

  it("drops forward entries on a new page and swaps the entry on a replace", () => {
    let set = createTabSet("/app/ws/a");
    set = recordNavigation(set, "/app/ws/b", "push");
    set = stepHistory(set, -1)!;
    set = recordNavigation(set, "/app/ws/c", "push");
    expect(stepHistory(set, 1)).toBeNull();

    set = recordNavigation(set, "/app/ws/c2", "replace");
    set = stepHistory(set, -1)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/a");
  });

  it("forgets a page's reported title when the tab moves to another page", () => {
    let set = createTabSet("/app/ws/projects/p/tasks/t");
    set = { ...set, tabs: set.tabs.map((tab) => ({ ...tab, title: "Fix login" })) };
    set = recordNavigation(set, "/app/ws/files", "push");
    expect(activeTab(set).title).toBeNull();
  });
});

describe("opening and closing tabs", () => {
  it("opens link tabs next to the selected tab and new tabs at the end", () => {
    let set = withTabs("/app/ws/a", "/app/ws/b");
    set = activateTab(set, set.tabs[0].id);
    set = openTab(set, "/app/ws/link", { activate: false, placement: "afterActive" })!;
    set = openTab(set, "/app/ws/new", { activate: false, placement: "end" })!;
    expect(routes(set)).toEqual(["/app/ws/a", "/app/ws/link", "/app/ws/b", "/app/ws/new"]);
    expect(currentRoute(activeTab(set))).toBe("/app/ws/a");
  });

  it("selects the right-hand neighbour after closing the selected tab, and never closes the last tab", () => {
    let set = withTabs("/app/ws/a", "/app/ws/b", "/app/ws/c");
    set = activateTab(set, set.tabs[1].id);
    set = closeTab(set, activeTab(set).id)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/c");

    set = closeTab(set, activeTab(set).id)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/a");
    expect(closeTab(set, activeTab(set).id)).toBeNull();
  });

  it("reopens the last closed tab with its history", () => {
    let set = withTabs("/app/ws/a", "/app/ws/b");
    set = recordNavigation(set, "/app/ws/b2", "push");
    set = closeTab(set, activeTab(set).id)!;
    set = reopenClosedTab(set)!;
    expect(currentRoute(activeTab(set))).toBe("/app/ws/b2");
    expect(currentRoute(activeTab(stepHistory(set, -1)!))).toBe("/app/ws/b");
    expect(reopenClosedTab(set)).toBeNull();
  });

  it("refuses to open more than the tab limit", () => {
    let set = createTabSet("/app/ws/0");
    for (let index = 1; index < MAX_TABS; index += 1) set = openTab(set, `/app/ws/${index}`, { activate: false, placement: "end" })!;
    expect(openTab(set, "/app/ws/extra", { activate: true, placement: "end" })).toBeNull();
  });

  it("moves a tab to a new position", () => {
    const set = withTabs("/app/ws/a", "/app/ws/b", "/app/ws/c");
    expect(routes(moveTab(set, set.tabs[2].id, 0))).toEqual(["/app/ws/c", "/app/ws/a", "/app/ws/b"]);
  });
});

describe("loaded tabs", () => {
  it("keeps only the selected tab and the most recently selected others loaded", () => {
    let set = createTabSet("/app/ws/0");
    for (let index = 1; index <= MAX_LOADED_TABS + 2; index += 1) set = openTab(set, `/app/ws/${index}`, { activate: true, placement: "end" })!;
    const unvisited = openTab(set, "/app/ws/background", { activate: false, placement: "end" })!;

    const loaded = loadedTabIds(unvisited);
    expect(loaded.size).toBe(MAX_LOADED_TABS);
    expect(loaded.has(unvisited.activeTabId)).toBe(true);
    expect(loaded.has(unvisited.tabs[0].id)).toBe(false);
    expect(loaded.has(unvisited.tabs[unvisited.tabs.length - 1].id)).toBe(false);
  });
});
