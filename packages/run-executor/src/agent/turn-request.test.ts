import { describe, expect, it } from "vitest";
import type { FunctionTool } from "openai/resources/responses/responses";
import { buildAgentTurnRequest, buildPromptCacheKey } from "./turn-request.js";
import { createPromptEnvelope, sealPromptEnvelope } from "./prompt-envelope.js";

function createBaseToolOptions() {
  return {
    webSearch: false,
    memorySearch: false,
    scheduleTask: false,
    subtasks: false,
    computerUse: false,
    enabledSkills: [],
    enabledSources: []
  };
}

describe("buildPromptCacheKey", () => {
  it("varies by prompt prefix hash so tool changes do not reuse stale cached prefixes", () => {
    expect(buildPromptCacheKey("task-1", "hash-a")).not.toBe(buildPromptCacheKey("task-1", "hash-b"));
  });

  it("hashes cache keys into OpenAI's prompt cache key length limit", () => {
    const key = buildPromptCacheKey("550e8400-e29b-41d4-a716-446655440000", "12345678901234567890");

    expect(key).toHaveLength(64);
    expect(key).toMatch(/^[a-f0-9]{64}$/);
  });

  it("preserves task variation", () => {
    expect(buildPromptCacheKey("task-1", "hash-a")).not.toBe(buildPromptCacheKey("task-2", "hash-a"));
  });

  it("keeps unexpectedly long inputs within the length limit", () => {
    const taskId = "task-with-a-nonstandard-id-that-is-too-long-for-openai-prompt-cache-keys";
    const key = buildPromptCacheKey(taskId, "hash-a");

    expect(key).toHaveLength(64);
  });
});

describe("buildAgentTurnRequest", () => {
  const loadableCapabilities = [{ id: "typst", description: "Create PDF-only reports." }];
  const prefixText = (request: { promptPrefixItems: unknown[] }) => JSON.stringify(request.promptPrefixItems);

  it("puts the tools section in the prompt prefix once, and keeps it there on a turn limited to note tools", () => {
    const base = { taskId: "task", promptEnvelope: createPromptEnvelope("Policy"), activeSkillTools: [],
      runToolOptions: { ...createBaseToolOptions(), subtasks: true }, codeMode: true, loadableCapabilities };
    const first = buildAgentTurnRequest({ ...base, availability: { contextManagementVersion: "v2" } });
    sealPromptEnvelope(base.promptEnvelope);
    const noteTurn = buildAgentTurnRequest({ ...base, availability: { contextManagementVersion: "v2", contextRecoveryPhase: "needs_note" } });
    const next = buildAgentTurnRequest({ ...base, availability: { contextManagementVersion: "v2" } });

    expect(prefixText(first)).toContain("- spawn_subagent: Start a subagent");
    expect(prefixText(first)).toContain("- `typst`: Create PDF-only reports.");
    expect(prefixText(noteTurn)).toBe(prefixText(first));
    expect(next.promptPrefixHash).toBe(first.promptPrefixHash);
    expect(base.promptEnvelope.conversationDeltas).toEqual([]);
  });

  it("lists what can be loaded without code mode, where every tool already has its definition", () => {
    const request = buildAgentTurnRequest({ taskId: "task", promptEnvelope: createPromptEnvelope("Policy"), activeSkillTools: [],
      runToolOptions: { ...createBaseToolOptions(), subtasks: true }, availability: {}, codeMode: false, loadableCapabilities });

    expect(prefixText(request)).toContain("- `typst`: Create PDF-only reports.");
    expect(prefixText(request)).not.toContain("spawn_subagent:");
  });

  it.each([false, true])("removes revoked native tools inherited from a fork (code mode %s)", (codeMode) => {
    const base = { taskId: "lane", promptEnvelope: createPromptEnvelope("Policy"),
      activeSkillTools: [], availability: {}, codeMode };
    const parent = buildAgentTurnRequest({ ...base, runToolOptions: { ...createBaseToolOptions(), webSearch: true } });
    const child = buildAgentTurnRequest({ ...base, runToolOptions: createBaseToolOptions(),
      fixedTools: { response: parent.responseTools, codeMode: parent.codeModeTools } });
    expect(parent.responseTools.some((tool) => tool.type === "web_search")).toBe(true);
    expect(child.responseTools.some((tool) => tool.type === "web_search")).toBe(false);
  });

  it.each([false, true])("adds tools enabled within a forked lane (code mode: %s)", (codeMode) => {
    const promptEnvelope = createPromptEnvelope("Forked prompt.");
    const skillTool: FunctionTool = {
      type: "function", name: "slides__draw", description: "Draw a slide.", strict: false,
      parameters: { type: "object", properties: {}, required: [] }
    };
    const base = { taskId: "lane", runToolOptions: { ...createBaseToolOptions(), scheduleTask: true },
      promptEnvelope, availability: { allowScheduleTools: true, loadedToolGroups: [] as string[] }, codeMode };
    const parent = buildAgentTurnRequest({ ...base, activeSkillTools: [] });
    sealPromptEnvelope(promptEnvelope);
    const fixedTools = { response: parent.responseTools, codeMode: parent.codeModeTools };
    const snapshot = structuredClone(fixedTools);
    const first = buildAgentTurnRequest({ ...base, fixedTools, activeSkillTools: [] });
    expect(first.responseTools).toEqual(parent.responseTools);
    expect(first.promptCacheKey).toBe(parent.promptCacheKey);

    const later = buildAgentTurnRequest({ ...base, fixedTools, activeSkillTools: [skillTool],
      availability: { allowScheduleTools: true, loadedToolGroups: ["task-scheduling"] } });
    const tools = codeMode ? later.codeModeTools : later.responseTools;
    const names = tools.filter((tool) => tool.type === "function").map((tool) => tool.name);
    expect(names).toEqual(expect.arrayContaining(["slides__draw", "schedule_task", "edit_current_task_schedule"]));
    expect(new Set(names).size).toBe(names.length);
    expect(fixedTools).toEqual(snapshot);
    if (codeMode) expect(later.responseTools).toEqual(first.responseTools);
  });

  it("injects enabled skill tools into the next model tool array", () => {
    const promptEnvelope = createPromptEnvelope("Base prompt.");
    const skillTool: FunctionTool = {
      type: "function",
      name: "pptx-studio__pptx_draw_slide_svg",
      description: "Draw an SVG visual for a slide.",
      strict: false,
      parameters: {
        type: "object",
        properties: {},
        required: []
      }
    };

    const beforeEnable = buildAgentTurnRequest({
      taskId: "task-1",
      runToolOptions: createBaseToolOptions(),
      activeSkillTools: [],
      promptEnvelope,
      availability: {}
    });
    const afterEnable = buildAgentTurnRequest({
      taskId: "task-1",
      runToolOptions: createBaseToolOptions(),
      activeSkillTools: [skillTool],
      promptEnvelope,
      availability: {}
    });

    expect(beforeEnable.responseTools.some((tool) => tool.type === "function" && tool.name === skillTool.name)).toBe(false);
    expect(afterEnable.responseTools.some((tool) => tool.type === "function" && tool.name === skillTool.name)).toBe(true);
    expect(afterEnable.promptPrefixHash).not.toBe(beforeEnable.promptPrefixHash);
    expect(afterEnable.promptCacheKey).not.toBe(beforeEnable.promptCacheKey);
  });

  it("keeps the code mode tool list, and so the cache key, the same when a skill or tool group loads", () => {
    const promptEnvelope = createPromptEnvelope("Base prompt.");
    const skillTool: FunctionTool = {
      type: "function",
      name: "pptx_studio__pptx_draw_slide_svg",
      description: "Draw an SVG visual for a slide.",
      strict: false,
      parameters: { type: "object", properties: {}, required: [] }
    };
    const request = (activeSkillTools: FunctionTool[], loadedToolGroups: string[]) => buildAgentTurnRequest({
      taskId: "task-1",
      runToolOptions: { ...createBaseToolOptions(), scheduleTask: true },
      activeSkillTools,
      promptEnvelope,
      availability: { allowScheduleTools: true, loadedToolGroups },
      codeMode: true
    });

    const before = request([], []);
    const after = request([skillTool], ["task-scheduling"]);

    expect(after.responseTools).toEqual(before.responseTools);
    expect(after.promptCacheKey).toBe(before.promptCacheKey);
    expect(after.codeModeTools.map((tool) => tool.name)).toEqual(expect.arrayContaining([skillTool.name, "schedule_task"]));
  });

  it("puts warm code mode tool signatures in the prompt prefix once and keeps the prefix stable across turns", () => {
    const promptEnvelope = createPromptEnvelope("Base prompt.");
    const request = () => buildAgentTurnRequest({
      taskId: "task-1",
      runToolOptions: createBaseToolOptions(),
      activeSkillTools: [],
      promptEnvelope,
      availability: {},
      codeMode: true
    });

    const first = request();
    sealPromptEnvelope(promptEnvelope);
    const second = request();
    const prefixText = JSON.stringify(first.promptPrefixItems);

    expect(prefixText).toContain("tools.view_image(args:");
    expect(prefixText).toContain("file_path: string;");
    expect(second.promptPrefixHash).toBe(first.promptPrefixHash);
    expect(promptEnvelope.conversationDeltas).toEqual([]);
  });

});
