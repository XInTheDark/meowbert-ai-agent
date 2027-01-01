/** @vitest-environment jsdom */
import { act, useRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationNavigation } from "@meowbert/shared/conversation-organization";
import type { ApiClient } from "../../../../lib/api";
import { buildTaskMapState } from "../../../../task/taskMapState";
import { useConversationNavigation } from "./useConversationNavigation";
import { ConversationNavigationPane } from "./ConversationNavigationPane";

const id = "10000000-0000-4000-8000-000000000001";
const data: ConversationNavigation = {
  enabled: true,
  active_leaf_message_id: id,
  progress: {
    goal: "Audit pipeline",
    status: "Found root cause in checkpoint resume.",
    steps: [
      {
        id: "audit",
        title: "Inspect repo & git history",
        status: "done",
        note: "Cosine warmup resets on resume.",
        parentId: null,
        refs: ["training/scheduler.py"],
        turnMessageId: id
      },
      {
        id: "fix",
        title: "Fix scheduler resume",
        status: "active",
        note: "Saving scheduler state_dict in checkpoint.",
        parentId: null,
        refs: [],
        turnMessageId: id
      }
    ],
    state: [
      {
        id: "root-cause",
        title: "Root cause",
        body: "LR warmup restarts from zero after resume.",
        refs: ["training/scheduler.py"],
        turnMessageId: id
      }
    ],
    milestones: [
      {
        id: "audit-complete",
        title: "Completed pipeline audit",
        summary: "Isolated the checkpoint bug.",
        refs: [],
        turnMessageId: id
      }
    ]
  },
  map: null,
  outline: null,
  turns: [{ id, message_ids: [id], user_message_id: null, summary: "Audit pipeline", has_summary: true, completed: true, index: 1 }],
  messages: []
};

let container: HTMLDivElement;
let root: Root;
const get = vi.fn(async () => data);
const api = { get } as unknown as ApiClient;
const onJump = vi.fn();

function Harness(props: { enabled: boolean; leafId?: string; overlay?: boolean }) {
  const navigation = useConversationNavigation({ api, taskId: "test", enabled: props.enabled, leafId: props.leafId ?? id, refreshKey: "1" });
  const chatFeedRef = useRef<HTMLDivElement>(null);
  const mapState = buildTaskMapState({ messages: [], persistedProgress: navigation.data?.progress ?? null, turns: navigation.data?.turns });
  return (
    <div ref={navigation.containerRef}>
      <button onClick={() => navigation.toggle("map")}>Map</button>
      {navigation.enabled ? (
        <ConversationNavigationPane
          controller={navigation}
          overlay={props.overlay ?? false}
          summaries
          chatFeedRef={chatFeedRef}
          mapState={mapState}
          onJump={onJump}
        />
      ) : null}
      <main ref={chatFeedRef}><button>Send message</button></main>
    </div>
  );
}

async function render(props: Parameters<typeof Harness>[0]) {
  await act(async () => root.render(<Harness {...props} />));
}
async function fetchNavigation() {
  await act(async () => { await vi.advanceTimersByTimeAsync(151); });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  get.mockResolvedValue(data);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const storage = new Map<string, string>();
  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      clear: () => storage.clear()
    }
  });
  window.localStorage.clear();
  window.localStorage.setItem("conversation-navigation:test:open", "true");
  window.localStorage.setItem("conversation-navigation:test:view", "map");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("conversation navigation (Map + Messages)", () => {
  it("renders Ongoing, Task state, and Milestones in order inside the Map tab", async () => {
    await render({ enabled: true });
    await fetchNavigation();
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]')).map((el) => el.textContent);
    expect(tabs).toEqual(["Map", "Messages"]);
    const text = container.textContent ?? "";
    expect(text).toContain("Audit pipeline");
    expect(text).toContain("Ongoing");
    expect(text).toContain("Fix scheduler resume");
    expect(text).toContain("Task state");
    expect(text).toContain("LR warmup restarts from zero after resume.");
    expect(text).toContain("Milestones");
    expect(text).toContain("Completed pipeline audit");
    expect(text.indexOf("Ongoing")).toBeLessThan(text.indexOf("Task state"));
    expect(text.indexOf("Task state")).toBeLessThan(text.indexOf("Milestones"));
  });

  it("gates reads and restores saved pane state when re-enabled", async () => {
    await render({ enabled: false });
    await fetchNavigation();
    expect(get).not.toHaveBeenCalled();
    expect(container.querySelector("aside")).toBeNull();
    await render({ enabled: true });
    await fetchNavigation();
    expect(container.querySelector("aside")?.hidden).toBe(false);
    expect(container.textContent).toContain("Fix scheduler resume");
  });

  it("jumps to the turn anchored to a map item", async () => {
    await render({ enabled: true, overlay: true });
    await fetchNavigation();
    const jump = container.querySelector<HTMLButtonElement>('[title="Jump to turn 1"]')!;
    await act(async () => jump.click());
    expect(onJump).toHaveBeenCalledWith(id);
    expect(container.querySelector("aside")?.hidden).toBe(true);
  });

  it("falls back to legacy outline markdown when no progress map exists yet", async () => {
    get.mockResolvedValue({
      ...data,
      progress: null,
      outline: { markdown: `## Key points\n\n[Revisit induction](#message-${id})`, message_id: id }
    });
    await render({ enabled: true });
    await fetchNavigation();
    expect(container.textContent).toContain("Revisit induction");
    await act(async () => container.querySelector<HTMLAnchorElement>(".conversation-outline-body a")!.click());
    expect(onJump).toHaveBeenCalledWith(id);
  });

  it("uses roving keyboard tabs between Map and Messages", async () => {
    await render({ enabled: true });
    await fetchNavigation();
    const activeTab = container.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')!;
    await act(async () => activeTab.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(document.activeElement?.textContent).toBe("Messages");
    expect(container.querySelectorAll('[role="tab"][tabindex="0"]')).toHaveLength(1);
  });

  it("contains overlay focus, closes on Escape, and restores the trigger", async () => {
    window.localStorage.setItem("conversation-navigation:test:open", "false");
    await render({ enabled: true, overlay: true });
    await fetchNavigation();
    const trigger = container.querySelector<HTMLButtonElement>("button")!;
    trigger.focus();
    await act(async () => trigger.click());
    expect(container.querySelector("main")?.inert).toBe(true);
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector("aside")?.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    expect(container.querySelector("main")?.inert).not.toBe(true);
  });

  it("honors the server gate when workspace bootstrap settings are stale", async () => {
    get.mockResolvedValue({ ...data, enabled: false, progress: null, outline: null, map: null, turns: [] });
    await render({ enabled: true });
    await fetchNavigation();
    expect(container.querySelector("aside")).toBeNull();
  });
});
