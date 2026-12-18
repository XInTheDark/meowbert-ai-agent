// @vitest-environment jsdom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { NavigateFunction } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiClient } from "../../../lib/api";
import { useWorkspaceBootstrap } from "./useWorkspaceBootstrap";

const payload = { user: { id: "u" }, workspaces: [{ id: "ws", name: "Team" }], projects: [], workspaceSettings: {}, activeProject: null };
const api = { get: vi.fn(async () => payload), primeGet: vi.fn() } as unknown as ApiClient & { get: ReturnType<typeof vi.fn> };
const targets = {
  setUser: vi.fn(),
  setWorkspaces: vi.fn(),
  setEnvironments: vi.fn(),
  setEnvironmentsWorkspaceId: vi.fn(),
  setWorkspaceSettings: vi.fn(),
  refreshWorkspaces: vi.fn(async () => undefined)
};
const stable = { onSessionExpired: vi.fn(), setFlash: vi.fn(), setNavError: vi.fn() };

function Workspace(props: { workspaceId: string; navigate: NavigateFunction }) {
  const { isBootstrapping } = useWorkspaceBootstrap({
    api,
    activeWorkspaceId: props.workspaceId,
    activeEnvironmentId: null,
    navigate: props.navigate,
    targets,
    ...stable
  });
  return <span>{isBootstrapping ? "loading" : "ready"}</span>;
}

describe("useWorkspaceBootstrap", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    api.get.mockClear();
    container = document.createElement("div");
    root = createRoot(container);
  });

  afterEach(() => act(() => root.unmount()));

  it("bootstraps once per workspace, not again on every page change", async () => {
    await act(async () => root.render(<Workspace workspaceId="ws" navigate={vi.fn()} />));
    expect(container.textContent).toBe("ready");
    expect(api.get).toHaveBeenCalledTimes(1);

    // The router hands out a new navigate function whenever the page changes.
    await act(async () => root.render(<Workspace workspaceId="ws" navigate={vi.fn()} />));
    expect(container.textContent).toBe("ready");
    expect(api.get).toHaveBeenCalledTimes(1);

    await act(async () => root.render(<Workspace workspaceId="other" navigate={vi.fn()} />));
    expect(api.get).toHaveBeenCalledTimes(2);
  });
});
