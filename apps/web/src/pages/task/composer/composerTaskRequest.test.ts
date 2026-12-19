import { describe, expect, it } from "vitest";
import type { ProjectCanvasSummary, TaskAttachment } from "../../../lib/types";
import { buildEmptyTaskInputDraft, type TaskInputDraft } from "../../../task/taskInputDrafts";
import { deriveComposerModes } from "./composerModes";
import { buildComposerTaskRequest, type ComposerTaskRequestInput } from "./composerTaskRequest";

const DEVICE_ID = "6f1c1e8e-3c1b-4c5e-9a43-2f9d6c1b7a10";

function buildInput(draftPatch: Partial<TaskInputDraft>, overrides: Partial<ComposerTaskRequestInput> = {}): ComposerTaskRequestInput {
  const draft = { ...buildEmptyTaskInputDraft(), prompt: "Do the thing", ...draftPatch };
  const canvas = overrides.canvas ?? null;
  return {
    draft,
    pendingTaskId: "task-1",
    toolOptions: draft.toolOptions,
    attachments: [],
    modes: deriveComposerModes(draft, canvas !== null, false),
    canvas,
    selectedAgentId: null,
    workspaceMemoryEnabled: false,
    networkAlreadyOff: false,
    isDesktop: true,
    isLocalTarget: draft.executionTarget.kind === "local",
    ...overrides
  };
}

describe("buildComposerTaskRequest", () => {
  it("sends a bridge target as a plain local target when the task is scheduled", () => {
    const draft = buildEmptyTaskInputDraft();
    const body = buildComposerTaskRequest(buildInput({
      executionTarget: { kind: "local", deviceId: DEVICE_ID, mode: "sandbox", bridge: true },
      taskParameters: { ...draft.taskParameters, schedule: { ...draft.taskParameters.schedule, type: "scheduled" } }
    }));

    expect(body.executionTarget).toEqual({ kind: "local", deviceId: DEVICE_ID, mode: "sandbox" });
  });

  it("keeps the bridge for a standard unscheduled task and sends cloud off the desktop", () => {
    const bridgeTarget = { kind: "local" as const, deviceId: DEVICE_ID, mode: "sandbox" as const, bridge: true };

    expect(buildComposerTaskRequest(buildInput({ executionTarget: bridgeTarget })).executionTarget).toEqual(bridgeTarget);
    expect(buildComposerTaskRequest(buildInput({ executionTarget: bridgeTarget }, { isDesktop: false }))).not.toHaveProperty("executionTarget");
  });

  it("attaches the worked-on canvas once and asks for a canvas update", () => {
    const canvas = { id: "canvas-1", name: "Board", rootPath: "canvases/board" } as ProjectCanvasSummary;
    const canvasAttachment: TaskAttachment = { id: "a-1", kind: "canvas", label: "Board", content: "Canvas: Board", relativePath: "canvases/board" };

    const withoutAttachment = buildComposerTaskRequest(buildInput({}, { canvas }));
    const alreadyAttached = buildComposerTaskRequest(buildInput({}, { canvas, attachments: [canvasAttachment] }));

    expect(withoutAttachment.attachments).toEqual([expect.objectContaining({ kind: "canvas", relativePath: "canvases/board" })]);
    expect(withoutAttachment).toMatchObject({ interactiveCanvasId: "canvas-1", interactiveCanvasIntent: "update" });
    expect(alreadyAttached.attachments).toEqual([canvasAttachment]);
  });

  it("refuses subtasks on a local target", () => {
    const draft = buildEmptyTaskInputDraft();
    const input = buildInput({
      executionTarget: { kind: "local", deviceId: DEVICE_ID, mode: "sandbox" },
      toolOptions: { ...draft.toolOptions, subtasks: true }
    });

    expect(() => buildComposerTaskRequest(input)).toThrow("Local tasks support standard and Agent Swarm runs");
  });

  it("requires matching local execution device for host_folder attachments", () => {
    const hostAttachment: TaskAttachment = {
      id: "host-1",
      kind: "host_folder",
      label: "my-repo",
      content: "/Users/jerry/Code/my-repo",
      deviceId: DEVICE_ID,
      grantId: "11111111-1111-4111-8111-111111111111"
    };

    const okBody = buildComposerTaskRequest(buildInput(
      { executionTarget: { kind: "local", deviceId: DEVICE_ID, mode: "sandbox" } },
      { attachments: [hostAttachment] }
    ));
    expect(okBody.attachments).toEqual([hostAttachment]);
    expect(okBody.message).toContain("- host folder: /Users/jerry/Code/my-repo");

    expect(() => buildComposerTaskRequest(buildInput(
      { executionTarget: { kind: "cloud" } },
      { attachments: [hostAttachment] }
    ))).toThrow("Host folder attachments require local execution");
  });
});
