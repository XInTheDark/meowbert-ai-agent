/** @vitest-environment jsdom */

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ApiClient } from "../../lib/api";
import { FileBrowserEntries } from "./FileBrowserEntries";
import { projectFileScope } from "./fileScope";
import { useFileListing } from "./useFileListing";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const get = vi.fn();
const api = { get } as unknown as ApiClient;
const noop = () => undefined;
const scopes = { p1: projectFileScope("p1"), p2: projectFileScope("p2") };
let container: HTMLDivElement;
let root: Root;
let load: (path?: string) => Promise<void>;

function Harness({ project }: { project: "p1" | "p2" }) {
  const listing = useFileListing({ api, scope: scopes[project], setError: noop, onLoadStart: noop });
  load = listing.loadFiles;
  return (
    <FileBrowserEntries
      isLoadingList={listing.isLoading}
      loadError={listing.loadError}
      onRetry={() => void listing.loadFiles(listing.requestedPath)}
      entries={listing.entries}
      sortedEntries={listing.entries}
      viewMode="list"
      selectedPaths={new Set()}
      allEntriesSelected={false}
      onToggleSelectAll={noop}
      onSortToggle={noop}
      renderSortIndicator={() => null}
      onEntryClick={noop}
      onEntryDoubleClick={noop}
      onContextMenu={noop}
      onCheckboxClick={noop}
    />
  );
}

const listingOf = (cwd: string, names: string[]) => ({
  cwd,
  parentPath: null,
  items: names.map((name) => ({ name, relativePath: name, kind: "file", sizeBytes: 1, modifiedAt: "2026-01-01T00:00:00Z", createdAt: "2026-01-01T00:00:00Z" }))
});

beforeEach(() => {
  get.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("reports a failed load instead of an empty folder, and retries the same path", async () => {
  act(() => root.render(<Harness project="p1" />));
  get.mockRejectedValueOnce(new Error("Storage is offline"));
  await act(() => load("docs"));
  expect(container.textContent).toContain("Storage is offline");
  expect(container.textContent).not.toContain("Folder is empty");

  get.mockResolvedValueOnce(listingOf("docs", ["plan.md"]));
  await act(async () => container.querySelector<HTMLButtonElement>("[role=alert] button")?.click());
  expect(get).toHaveBeenLastCalledWith("/api/projects/p1/files?path=docs");
  expect(container.textContent).toContain("plan.md");
  expect(container.textContent).not.toContain("Storage is offline");
});

it("does not keep another project's files on screen when the new project fails to load", async () => {
  act(() => root.render(<Harness project="p1" />));
  get.mockResolvedValueOnce(listingOf("", ["secret.md"]));
  await act(() => load(""));
  expect(container.textContent).toContain("secret.md");

  act(() => root.render(<Harness project="p2" />));
  get.mockRejectedValueOnce(new Error("Storage is offline"));
  await act(() => load(""));
  expect(container.textContent).not.toContain("secret.md");
  expect(container.textContent).toContain("Storage is offline");
});
