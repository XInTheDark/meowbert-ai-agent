/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminAntigravityCredential, AntigravityCacheLifetimeReport } from "@meowbert/shared";
const { api } = vi.hoisted(() => ({ api: { get: vi.fn() } }));
vi.mock("../../../contexts/WorkspaceContext", () => ({ useWorkspaceApp: () => ({ api }) }));
import { AntigravityCacheLifetime } from "./AntigravityCacheLifetime";

const credentials = [{ id: "cred-a", label: "Personal" }, { id: "cred-b", label: "Work" }] as AdminAntigravityCredential[];

function bucket(key: string, requests: number, inputTokens: number, cachedInputTokens: number) {
  return { key, requests, inputTokens, cachedInputTokens };
}

const report = {
  days: 7,
  unmatchedRequests: 0,
  models: [{
    model: "agy-neon",
    promptCacheTtlSeconds: 1800,
    buckets: [
      bucket("under_1m", 1204, 1000, 910),
      bucket("1m_5m", 1, 1000, 500),
      bucket("5m_15m", 0, 0, 0),
      bucket("15m_30m", 0, 0, 0),
      bucket("30m_60m", 0, 0, 0),
      bucket("over_60m", 0, 0, 0)
    ]
  }]
} as AntigravityCacheLifetimeReport;

let container: HTMLDivElement;
let root: Root;

async function render(accounts = credentials) {
  await act(async () => root.render(<AntigravityCacheLifetime credentials={accounts} />));
}

async function choose(label: string, value: string) {
  const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  api.get.mockResolvedValue(report);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("AntigravityCacheLifetime", () => {
  it("shows the hit rate per idle gap, and tells unsampled gaps apart from gaps with no requests", async () => {
    await render();
    const rows = [...container.querySelectorAll(".agy-quota-bucket")].map((row) => row.textContent);
    expect(rows[0]).toBe("Under 1 min91% cached, 1,204 requests");
    expect(rows[1]).toBe("1 to 5 min50% cached, 1 request");
    expect(rows[2]).toBe("5 to 15 minNo requests");
    expect(rows[4]).toBe("30 to 60 minNot sampled");
    expect(container.textContent).toContain("Configured lifetime 30 min");
  });

  it("reloads the report for the chosen account, window and local hours", async () => {
    await render();
    expect(api.get).toHaveBeenLastCalledWith("/api/admin/antigravity/cache-lifetime?days=7");

    await choose("Account", "cred-b");
    await choose("Time window", "30");
    await choose("Time of day", "18");

    const lastPath = new URL(api.get.mock.lastCall![0], "http://localhost");
    expect(Object.fromEntries(lastPath.searchParams)).toEqual({
      days: "30",
      credentialId: "cred-b",
      hourFrom: "18",
      hourTo: "24",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
    });
  });

  it("goes back to all accounts when the chosen account is removed", async () => {
    await render();
    await choose("Account", "cred-b");
    await render([credentials[0]!]);
    expect(api.get).toHaveBeenLastCalledWith("/api/admin/antigravity/cache-lifetime?days=7");
  });

  it("says so when nothing was sampled, and offers a retry when loading fails", async () => {
    api.get.mockResolvedValueOnce({ days: 7, models: [], unmatchedRequests: 0 });
    await render();
    expect(container.textContent).toContain("No requests sampled in this window.");

    api.get.mockRejectedValueOnce(new Error("Request failed"));
    await choose("Time window", "1");
    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Request failed");
    expect(container.textContent).not.toContain("No requests sampled");

    await act(async () => container.querySelector<HTMLButtonElement>("button")!.click());
    expect(container.querySelectorAll(".agy-quota-bucket")).toHaveLength(6);
  });
});
