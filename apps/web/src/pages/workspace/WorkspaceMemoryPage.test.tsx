/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../../contexts/WorkspaceContext", () => ({ useWorkspaceApp: vi.fn() }));
import { useWorkspaceApp } from "../../contexts/WorkspaceContext";
import { WorkspaceMemoryPage } from "./WorkspaceMemoryPage";

const step = { id: "b".repeat(40), parentId: "a".repeat(40), at: new Date().toISOString(), source: "task", title: "Tidy up notes", taskId: null, projectId: "p1", userId: null, files: 1, records: 0 };
let historyAvailable: boolean;
let post: ReturnType<typeof vi.fn>;
let container: HTMLDivElement;
let root: Root;

const get = vi.fn(async (path: string) => {
  if (path.includes("/history/status")) return { available: historyAvailable };
  if (path.includes(`/history/${step.id}`)) return { step, files: [{ path: "projects/p1/deploy.md", status: "edited", binary: false, truncated: false, lines: [{ kind: "del", text: "careful steps" }] }], records: [] };
  if (path.includes("/memory/history")) return { steps: [step], hasMore: false };
  if (path.includes("/memory/records")) return { records: [{ id: "r1", key: "release-branch", scope: "project", value: "Release from main.", pinned: true, source: "user", link: null, ownerTaskId: null, status: "active", version: 1, retiredReason: null, projectId: "p1", taskId: null, createdAt: step.at, updatedAt: step.at }] };
  if (path.includes("/memory/files/content")) return { file: { path: "MEMORY.md", content: "# Atlas overview", hash: "h", modifiedAt: step.at } };
  if (path.includes("/memory/files")) return { files: [{ path: "MEMORY.md", size: 10, modifiedAt: step.at }] };
  return { enabled: true, latestRefresh: null };
});

function mockApp(fileHost: { kind: string; deviceId?: string; backendId?: string }) {
  vi.mocked(useWorkspaceApp).mockReturnValue({
    api: { get, post, put: vi.fn(), delete: vi.fn() }, activeWorkspaceId: "w1", activeProjectId: "p1",
    environments: [{ id: "p1", name: "Atlas" }], workspaces: [{ id: "w1", role: "owner", fileHost }],
    workspaceSettings: { memoryEnabled: true }, user: { id: "u1" }, setFlash: vi.fn()
  } as never);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  historyAvailable = true;
  post = vi.fn(async (path: string) => path.endsWith("restore-preview")
    ? { plan: { files: [{ path: "projects/p1/deploy.md", action: "revert" }], records: [], skipped: [], runningTasks: 1 } }
    : {});
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); });

async function show() {
  await act(async () => root.render(<MemoryRouter><WorkspaceMemoryPage /></MemoryRouter>));
  await act(async () => {});
}
const button = (label: string) => Array.from(document.body.querySelectorAll("button")).find((item) => item.textContent?.trim() === label || item.getAttribute("aria-label") === label);
const click = async (label: string) => act(async () => button(label)!.click());

describe("Memory page", () => {
  it("shows no history when the admin has not turned it on", async () => {
    historyAvailable = false;
    mockApp({ kind: "server", backendId: "local-default" });
    await show();
    expect(container.textContent).toContain("Atlas overview");
    expect(button("History")).toBeUndefined();
  });

  it("shows records, but no files, for a device workspace opened in a browser", async () => {
    mockApp({ kind: "device", deviceId: "11111111-1111-4111-8111-111111111111" });
    await show();
    expect(container.textContent).toContain("Release from main.");
    expect(container.textContent).toContain("Memory files are on the workspace's device");
    expect(get.mock.calls.some(([path]) => String(path).includes("/memory/files"))).toBe(false);
  });

  it("restores to before a step only after showing what would change", async () => {
    mockApp({ kind: "server", backendId: "local-default" });
    await show();
    await click("History");
    await act(async () => {});
    await click("Restore to before this");
    await act(async () => {});
    expect(document.body.textContent).toContain("Restored to its earlier text");
    expect(document.body.textContent).toContain("1 task still running");
    expect(post).not.toHaveBeenCalledWith(`/api/workspaces/w1/memory/history/${step.id}/restore`, expect.anything());
    await click("Restore");
    expect(post).toHaveBeenCalledWith(`/api/workspaces/w1/memory/history/${step.id}/restore`, { projectId: "p1" });
  });
});
