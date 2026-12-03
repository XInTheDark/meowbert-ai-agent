/** @vitest-environment jsdom */

import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TaskSelectionBar } from "./TaskSelectionBar";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(selectedTaskIds: string[]) {
  const actions = {
    selectedTaskIds,
    activeTaskActionId: null,
    openMenuId: null,
    setSelectedTaskIds: vi.fn(),
    toggleSelectAllVisible: vi.fn(),
    setMoveTarget: vi.fn(),
    setOpenMenuId: vi.fn(),
    handleSetSelectedTasksTrashed: vi.fn()
  };
  const browser = { actions, taskList: { tasks: [{ id: "a" }, { id: "b" }], scopeFilter: "active" } };
  act(() => root.render(
    <TaskSelectionBar browser={browser as unknown as ComponentProps<typeof TaskSelectionBar>["browser"]} menuRef={null} />
  ));
  return actions;
}

const button = (name: string) => [...container.querySelectorAll("button")]
  .find((item) => item.textContent === name || item.getAttribute("aria-label") === name);

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

it("shows nothing until a task is selected", () => {
  render([]);
  expect(container.childElementCount).toBe(0);
});

it("offers the rest of the page, moves and clears the selection", () => {
  const actions = render(["a"]);
  act(() => button("Select page")?.click());
  expect(actions.toggleSelectAllVisible).toHaveBeenCalledWith(true);
  act(() => button("Move")?.click());
  expect(actions.setMoveTarget).toHaveBeenCalledWith({ kind: "tasks", taskIds: ["a"] });
  act(() => button("Clear selection")?.click());
  expect(actions.setSelectedTaskIds).toHaveBeenCalledWith([]);
});

it("drops the select page button once the whole page is selected", () => {
  render(["a", "b"]);
  expect(button("Select page")).toBeUndefined();
});
