import { describe, expect, it } from "vitest";
import type { FunctionTool } from "openai/resources/responses/responses";
import { buildSkillEnabledPromptDelta, findEnabledTools, findSkillsEnabledInHistory } from "./skill-prompt.js";

function skillTool(name: string, description: string): FunctionTool {
  return { type: "function", name, description, strict: true,
    parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false } };
}

const compile = skillTool("typst__compile", "Compile a Typst file to PDF. Returns the page count.");

describe("buildSkillEnabledPromptDelta", () => {
  it("gives a small skill's tools with their arguments in code mode, where the model has no definitions to read", () => {
    const update = buildSkillEnabledPromptDelta({ skillId: "typst", doc: "Write the source first.", tools: [compile], insideExec: true });

    expect(update).toContain("tools.typst__compile(args: {\n  path: string;\n}): Promise<any>");
    expect(update).toContain("Skill guidance:\nWrite the source first.");
  });

  it("lists one line per tool for a large skill, and whenever the tools come with definitions", () => {
    const many = Array.from({ length: 80 }, (_, index) => skillTool(`big__tool_${index}`, "Do one thing. More detail."));
    const large = buildSkillEnabledPromptDelta({ skillId: "big", doc: null, tools: many, insideExec: true });
    const direct = buildSkillEnabledPromptDelta({ skillId: "typst", doc: null, tools: [compile], insideExec: false });

    expect(large).toContain("- big__tool_79: Do one thing.");
    expect(large).toContain("search_tools");
    expect(large).not.toContain("tools.big__tool_0(");
    expect(direct).toContain("- typst__compile: Compile a Typst file to PDF.");
    expect(direct).not.toContain("tools.typst__compile(");
  });

  it("stays recognizable to a later run restoring the skills a conversation enabled", () => {
    const update = buildSkillEnabledPromptDelta({ skillId: "typst", doc: null, tools: [compile], insideExec: true });

    expect(findSkillsEnabledInHistory([{ role: "system", content: update }])).toEqual(["typst"]);
  });
});

describe("findEnabledTools", () => {
  it("finds a skill's tools and a built-in group's, and keeps a name it has no definition for", () => {
    const tools = findEnabledTools(["typst__compile", "schedule_task", "unknown__tool"], [compile]);

    expect(tools.map((tool) => [tool.name, Boolean(tool.description)])).toEqual([
      ["typst__compile", true], ["schedule_task", true], ["unknown__tool", false]
    ]);
  });
});
