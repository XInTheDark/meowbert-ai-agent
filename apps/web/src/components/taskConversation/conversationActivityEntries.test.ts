import { toDisplayTaskMessage } from "@meowbert/shared/task-message-display";
import { describe, expect, it } from "vitest";
import type { TaskMessage } from "../../lib/types";
import { buildConversationDisplayEntries, getConversationActivityGroups } from "./conversationActivityEntries";
import { buildStableHistoricalToolGroupDescriptors, resolveToolInspectorSelection } from "./shared";

function message(id: string, role: TaskMessage["role"], content_json: TaskMessage["content_json"]): TaskMessage {
  return toDisplayTaskMessage({ id, role, content_json, created_at: "2026-09-11T00:00:00.000Z", parent_message_id: null, edited_from_message_id: null });
}

const tool = (id: string): TaskMessage => message(id, "tool", { tool: "run_shell", callId: id, durationMs: 100 });
const retry = (id: string): TaskMessage => message(id, "system", { text: "Model request failed (attempt 1/6): Timeout. Retrying in 3s..." });
const response = (id: string, callId: string, text = "", output = "image shown"): TaskMessage => message(id, "assistant", { text, response_items: [
  { type: "function_call", call_id: callId, name: "view_image", arguments: "{}" },
  { type: "function_call_output", call_id: callId, output }
] });

describe("conversation activity consolidation", () => {
  it("merges tool records and response tools across retries, recovery notices, and empty assistants", () => {
    const recovery = message("recovery", "system", { text: "[System: Recovered missing tool output for function call call_2.]" });
    const messages = [tool("call_1"), retry("retry"), response("empty", "call_2"), recovery, tool("call_3"),
      response("final", "call_3", "Done.")];
    const snapshot = JSON.stringify(messages);
    const entries = buildConversationDisplayEntries(messages);
    const [group] = getConversationActivityGroups(messages);
    expect(entries.map((entry) => entry.kind)).toEqual(["activity", "message"]);
    expect(group.toolGroup.map((item) => item.content_json.callId)).toEqual(["call_1", "call_2", "call_3"]);
    expect(group.notices.map((item) => item.id)).toEqual(["retry", "recovery"]);
    expect(JSON.stringify(messages)).toBe(snapshot);
  });

  it("keeps visible messages, artifacts, and checkpoints as activity boundaries", () => {
    const messages = [tool("first"), message("commentary", "assistant", { text: "Checking the image." }), tool("second"),
      message("image", "tool", { inline_artifact: { type: "image", relative_path: "image.png", mime_type: "image/png" } }),
      tool("third"), message("checkpoint", "system", { kind: "context_checkpoint", checkpoint: "Saved", text: "Checkpoint" }),
      tool("fourth"), message("user", "user", { text: "Continue" }), tool("fifth")];
    expect(buildConversationDisplayEntries(messages).map((entry) => entry.kind)).toEqual([
      "activity", "message", "activity", "artifact", "activity", "message", "activity", "message", "activity"
    ]);
  });

  it("carries progress across turns and marked artifacts within a turn", () => {
    const progress = (id: string, value: unknown): TaskMessage => message(id, "tool", { tool: "update_progress", callId: id, progress: value });
    const marked = (id: string, paths: string[], removed: string[] = []): TaskMessage => message(id, "tool", {
      tool: "mark_artifact", callId: id, artifact_paths: paths, removed_artifact_paths: removed
    });
    const entries = buildConversationDisplayEntries([
      message("u1", "user", { text: "make a handout" }),
      progress("p1", { goal: "Build the handout", steps: [{ title: "Research", status: "active" }, { title: "Draft", status: "pending" }] }),
      marked("m1", ["draft.pdf"]),
      message("note", "assistant", { text: "Research done." }),
      progress("p2", { goal: null, steps: [{ title: "Research", status: "done" }, { title: "Draft", status: "active" }] }),
      marked("m2", ["handout.pdf"], ["draft.pdf"]),
      message("u2", "user", { text: "thanks" }),
      tool("later")
    ]);
    const turnStates = entries.flatMap((entry) => entry.kind === "activity" ? [entry.turnState] : []);
    const latest = {
      goal: "Build the handout",
      status: null,
      steps: [
        { id: "research", title: "Research", status: "done", note: null, parentId: null, refs: [], turnMessageId: null },
        { id: "draft", title: "Draft", status: "active", note: null, parentId: null, refs: [], turnMessageId: null }
      ],
      state: [],
      milestones: []
    };
    expect(turnStates).toEqual([
      {
        progress: {
          goal: "Build the handout",
          status: null,
          steps: [
            { id: "research", title: "Research", status: "active", note: null, parentId: null, refs: [], turnMessageId: null },
            { id: "draft", title: "Draft", status: "pending", note: null, parentId: null, refs: [], turnMessageId: null }
          ],
          state: [],
          milestones: []
        },
        artifactPaths: ["draft.pdf"]
      },
      { progress: latest, artifactPaths: ["handout.pdf"] },
      { progress: latest, artifactPaths: [] }
    ]);
  });

  it("shows cleared steps instead of restoring the previous ones", () => {
    const progress = (id: string, value: unknown): TaskMessage => message(id, "tool", { tool: "update_progress", callId: id, progress: value });
    const entries = buildConversationDisplayEntries([
      progress("p1", { goal: "Build the handout", status: null, steps: [{ title: "Draft", status: "active", note: null }] }),
      message("note", "assistant", { text: "Plan changed." }),
      progress("p2", { goal: "Build the handout", status: "Dropped the draft.", steps: [] })
    ]);
    const last = entries.flatMap((entry) => entry.kind === "activity" ? [entry.turnState] : []).at(-1);
    expect(last?.progress).toEqual({ goal: "Build the handout", status: "Dropped the draft.", steps: [], state: [], milestones: [] });
  });

  it("shows a file once per turn when the same canvas is shown again", () => {
    const shown = (id: string, callId: string): TaskMessage => message(id, "tool", {
      callId, inline_artifact: { type: "html", relative_path: "diagram.html" }
    });
    const entries = buildConversationDisplayEntries([
      message("u1", "user", { text: "draw" }), shown("a", "c1"), tool("fix"), shown("b", "c2"),
      message("u2", "user", { text: "again" }), shown("c", "c3")
    ]);
    expect(entries.filter((entry) => entry.kind === "artifact").map((entry) => entry.key)).toEqual(["b", "c"]);
  });

  it("keeps multiple reasoning summaries in one activity group", () => {
    const thought = (id: string, text: string) => message(id, "assistant", { text: "", response_items: [
      { type: "reasoning", summary: [{ type: "summary_text", text }] }
    ] });
    const groups = getConversationActivityGroups([tool("first"), thought("a", "First thought"), retry("retry"),
      tool("second"), thought("b", "Second thought")]);
    expect(groups).toHaveLength(1);
    expect(groups[0].thoughts.map((item) => item.content)).toEqual(["First thought", "Second thought"]);
  });

  it("deduplicates replayed response calls by their exact call ID", () => {
    const [group] = getConversationActivityGroups([response("a", "one"), retry("retry"), response("b", "one"), response("c", "two")]);
    expect(group.toolGroup.map((item) => item.content_json.callId)).toEqual(["one", "two"]);
  });

  it("keeps the latest output when a response call is replayed after recovery", () => {
    const first = response("a", "one");
    const completed = response("b", "one", "", "Completed output");
    const [group] = getConversationActivityGroups([first, retry("retry"), completed]);
    expect(group.toolGroup).toHaveLength(1);
    expect(group.toolGroup[0].id).toBe("a:response-tool:one");
    expect(group.toolGroup[0].content_json.response_function_output).toMatchObject({ output: "Completed output" });
  });

  it("updates an open inspector with merged calls and hydrated output", () => {
    const first = tool("first");
    const hydrated = { ...first, content_json: { ...first.content_json, stdout: "Full output" } };
    const messages = [hydrated, retry("retry"), response("a", "second"), tool("third")];
    const resolved = resolveToolInspectorSelection({ kind: "historical", groupKey: "tool-group:first", toolGroup: [first] }, messages, []);
    expect(resolved?.kind).toBe("historical");
    if (resolved?.kind !== "historical") return;
    expect(resolved.toolGroup).toHaveLength(3);
    expect(resolved.toolGroup[0].content_json.stdout).toBe("Full output");
  });

  it("preserves group identity and refreshes error lists after the visible window slides", () => {
    const first = tool("first");
    const notice = retry("notice");
    const second = tool("second");
    const initial = buildStableHistoricalToolGroupDescriptors([first, notice, second], [], 0);
    const next = buildStableHistoricalToolGroupDescriptors([notice, second, retry("new")], initial.descriptors, initial.nextCounter);
    expect(next.descriptors[0].key).toBe(initial.descriptors[0].key);
    const selected = resolveToolInspectorSelection({ kind: "historical", groupKey: "tool-group:first", toolGroup: [],
      view: "notices", notices: [notice] }, [notice, second, retry("new")], []);
    expect(selected?.kind === "historical" && selected.notices?.map((item) => item.id)).toEqual(["notice", "new"]);
  });
});
