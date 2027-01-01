/** @vitest-environment jsdom */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TaskProgress } from "@meowbert/shared/task-progress";
import { LiveMapAnchor } from "./LiveMapAnchor";
import { TaskMapActionContext } from "./TaskMapActionContext";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const sampleProgress: TaskProgress = {
  goal: "Verify root search parity",
  status: "Replaying four full-game policies.",
  steps: [
    { id: "s1", title: "Recover experiment state", status: "done", note: "Verified refs.", parentId: null, refs: ["git/refs"], turnMessageId: null },
    { id: "s2", title: "Run paired games", status: "done", note: "3,125 terminal games.", parentId: null, refs: [], turnMessageId: null },
    { id: "s3", title: "Measure move benefit", status: "active", note: "Running 304 openings.", parentId: null, refs: ["PLAN.md"], turnMessageId: null },
    { id: "s4", title: "Write report", status: "pending", note: null, parentId: null, refs: [], turnMessageId: null }
  ],
  state: [
    { id: "baseline", title: "Baseline", body: "PRB-008 stats match.", refs: [], turnMessageId: null }
  ],
  milestones: []
};

describe("LiveMapAnchor", () => {
  it("renders a vertical stepper with active step expanded and done steps collapsible without a horizontal tab strip", async () => {
    const onOpenMap = vi.fn();
    const onInspect = vi.fn();

    await act(async () => {
      root.render(
        <TaskMapActionContext.Provider value={onOpenMap}>
          <LiveMapAnchor
            title="Worked for 111.0s"
            count={16}
            detail="Running probe script"
            progress={sampleProgress}
            artifactPaths={[]}
            running
            active={false}
            onInspectCalls={onInspect}
          />
        </TaskMapActionContext.Provider>
      );
    });

    expect(container.querySelector('[role="tablist"]')).toBeNull();
    expect(container.querySelectorAll('[role="listitem"]')).toHaveLength(4);
    expect(container.textContent).toContain("Running 304 openings.");
    expect(container.textContent).toContain("PLAN.md");
    expect(container.textContent).not.toContain("Verified refs.");

    const doneButton = Array.from(container.querySelectorAll<HTMLButtonElement>(".live-map-step-trigger"))
      .find((btn) => btn.textContent?.includes("Recover experiment state"))!;
    await act(async () => doneButton.click());
    expect(container.textContent).toContain("Verified refs.");

    const mapButton = container.querySelector<HTMLButtonElement>(".live-map-open-btn")!;
    await act(async () => mapButton.click());
    expect(onOpenMap).toHaveBeenCalledTimes(1);
  });

  it("collapses long runs of earlier completed steps behind an inline reveal button", async () => {
    const longProgress: TaskProgress = {
      ...sampleProgress,
      steps: [
        { id: "d1", title: "Done 1", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "d2", title: "Done 2", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "d3", title: "Done 3", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "d4", title: "Done 4", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "d5", title: "Done 5", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "a1", title: "Active step", status: "active", note: "In flight.", parentId: null, refs: [], turnMessageId: null }
      ]
    };

    await act(async () => {
      root.render(
        <LiveMapAnchor
          title="Working"
          count={4}
          progress={longProgress}
          artifactPaths={[]}
          running
          active={false}
          onInspectCalls={() => {}}
        />
      );
    });

    expect(container.textContent).toContain("2 earlier completed steps");
    expect(container.textContent).not.toContain("Done 1");

    const reveal = container.querySelector<HTMLButtonElement>(".live-map-earlier-btn")!;
    await act(async () => reveal.click());
    expect(container.textContent).toContain("Done 1");
  });
});
