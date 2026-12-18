import { beforeEach, describe, expect, it } from "vitest";
import { activeTab, createTabSet, currentRoute, openTab, recordNavigation } from "./tabModel";
import { loadTabSet, saveTabSet } from "./tabStorage";

class MemoryStorage implements Storage {
  private items = new Map<string, string>();
  get length(): number { return this.items.size; }
  clear(): void { this.items.clear(); }
  getItem(key: string): string | null { return this.items.get(key) ?? null; }
  key(index: number): string | null { return [...this.items.keys()][index] ?? null; }
  removeItem(key: string): void { this.items.delete(key); }
  setItem(key: string, value: string): void { this.items.set(key, value); }
}

describe("tab storage", () => {
  let storage: MemoryStorage;
  beforeEach(() => { storage = new MemoryStorage(); });

  it("restores each tab's current page, title and the selected tab, without session history", () => {
    let set = createTabSet("/app/ws/a");
    set = recordNavigation(set, "/app/ws/a2", "push");
    set = openTab(set, "/app/ws/b", { activate: false, placement: "end" })!;
    set = { ...set, tabs: set.tabs.map((tab, index) => (index === 1 ? { ...tab, title: "Notes" } : tab)) };
    saveTabSet(storage, "s:ws", set);

    const restored = loadTabSet(storage, "s:ws")!;
    expect(restored.tabs.map(currentRoute)).toEqual(["/app/ws/a2", "/app/ws/b"]);
    expect(restored.tabs[1].title).toBe("Notes");
    expect(activeTab(restored).id).toBe(set.activeTabId);
    expect(restored.tabs[0].history).toHaveLength(1);
  });

  it("keeps only the most recently used workspaces", () => {
    for (let index = 0; index < 25; index += 1) {
      saveTabSet(storage, `s:ws${index}`, createTabSet(`/app/ws${index}/projects`), index);
    }
    expect(loadTabSet(storage, "s:ws0")).toBeNull();
    expect(loadTabSet(storage, "s:ws24")).not.toBeNull();
  });

  it("ignores saved data it cannot read", () => {
    storage.setItem("meowbert.desktopTabs.v1", "{not json");
    expect(loadTabSet(storage, "s:ws")).toBeNull();
    storage.setItem("meowbert.desktopTabs.v1", JSON.stringify({ "s:ws": { tabs: [{ id: 1 }], activeTabId: "x" } }));
    expect(loadTabSet(storage, "s:ws")).toBeNull();
  });
});
