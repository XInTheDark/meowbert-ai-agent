/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock("../../../contexts/WorkspaceContext", () => ({ useWorkspaceApp: () => ({ api }) }));
import { AntigravityTab } from "./AntigravityTab";

function credential(id: string, label: string) {
  return {
    id, label, email: null, tierName: null, tierId: null, selected: id === "a", lastError: null, lastUsedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z", rotationIncluded: true, lastPickedAt: null, rotationCurrentSince: null,
    quota: { groups: null, checkedAt: null, error: null, cooldowns: {} }
  };
}
const credentials = [credential("a", "Personal"), credential("b", "Work")];
const rotation = { enabled: true, strategy: "fixed_order", reservePercent: 5, maxConcurrentAccounts: null };

let container: HTMLDivElement; let root: Root;
const order = () => [...container.querySelectorAll<HTMLElement>("[data-account-id]")].map((row) => row.dataset.accountId);
const handle = (label: string) => container.querySelector<HTMLElement>(`button[aria-label^="Move ${label}"]`)!;

beforeEach(async () => {
  vi.resetAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div"); document.body.appendChild(container); root = createRoot(container);
  api.get.mockImplementation(async (path: string) => path.includes("/cache-lifetime")
    ? { days: 7, models: [], unmatchedRequests: 0 }
    : { credentials, rotation });
  api.put.mockImplementation(async (_path: string, body: { accounts: Array<{ id: string }> }) => ({
    rotation, credentials: body.accounts.map(({ id }) => credentials.find((entry) => entry.id === id))
  }));
  await act(async () => root.render(<AntigravityTab />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

describe("Antigravity rotation settings", () => {
  it("saves a new fixed order from the keyboard", async () => {
    await act(async () => { handle("Work").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })); });
    expect(api.put).toHaveBeenCalledWith("/api/admin/antigravity/rotation", {
      ...rotation, accounts: [{ id: "b", included: true }, { id: "a", included: true }]
    });
    expect(order()).toEqual(["b", "a"]);
  });

  it("commits a drag released outside the handle, and Escape cancels one without saving", async () => {
    const list = container.querySelector<HTMLElement>('ul[aria-label="Antigravity accounts"]')!;
    for (const row of list.querySelectorAll("[data-account-id]")) {
      row.getBoundingClientRect = () => ({ top: 0, height: 10 }) as DOMRect;
    }
    const drag = async () => {
      await act(async () => { handle("Personal").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0 })); });
      await act(async () => { window.dispatchEvent(new MouseEvent("pointermove", { clientY: 50 })); });
      expect(order()).toEqual(["b", "a"]);
    };
    await drag();
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    await act(async () => { window.dispatchEvent(new MouseEvent("pointerup")); });
    expect(order()).toEqual(["a", "b"]);
    expect(api.put).not.toHaveBeenCalled();
    await drag();
    await act(async () => { window.dispatchEvent(new MouseEvent("pointerup")); });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(order()).toEqual(["b", "a"]);
  });

  it("puts the previous state back when saving fails", async () => {
    api.put.mockRejectedValue(new Error("Save failed"));
    await act(async () => container.querySelector<HTMLInputElement>('input[role="switch"]')!.click());
    expect(container.querySelector<HTMLInputElement>('input[role="switch"]')!.checked).toBe(true);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Save failed");
  });

  it("saves concurrency limit changes when toggled", async () => {
    const toggle = [...container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
      .find((input) => input.closest("label")?.textContent?.includes("Limit concurrent accounts"))!;
    expect(toggle.checked).toBe(false);
    await act(async () => { toggle.click(); });
    expect(api.put).toHaveBeenCalledWith("/api/admin/antigravity/rotation", {
      ...rotation,
      maxConcurrentAccounts: 1,
      accounts: [{ id: "a", included: true }, { id: "b", included: true }]
    });
  });
});
