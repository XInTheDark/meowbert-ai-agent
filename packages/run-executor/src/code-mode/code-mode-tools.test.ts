import { describe, expect, it } from "vitest";
import type { FunctionTool, Tool } from "openai/resources/responses/responses";
import { buildResponseTools } from "../agent-tools/index.js";
import { buildToolsPromptDeltas, TOOL_CATALOG_PROMPT_REASON, WARM_TOOLS_PROMPT_REASON } from "./tools-prompt.js";
import { buildCodeModeToolSet } from "./code-mode-tools.js";

const options = { webSearch: true, memorySearch: true, scheduleTask: false, subtasks: true, computerUse: false, enabledSkills: [], enabledSources: [] };

function toolsPrompt(nestedTools: FunctionTool[], reason: string, loadable: Array<{ id: string; description: string }> = []): string {
  return buildToolsPromptDeltas({ nestedTools, loadable, canEnableSkills: true }).find((delta) => delta.reason === reason)?.content ?? "";
}

function toolName(tool: Tool): string {
  return "name" in tool && typeof tool.name === "string" ? tool.name : tool.type;
}

describe("buildCodeModeToolSet", () => {
  it("keeps turn-ending and context tools direct and moves the rest behind exec", () => {
    const tools = buildResponseTools(options, [], { allowWaitTool: true, contextManagementVersion: "v2" });
    const { responseTools, nestedTools } = buildCodeModeToolSet(tools, 600);
    const directNames = responseTools.map(toolName);
    const nestedNames = nestedTools.map((tool) => tool.name);

    expect(directNames).toEqual(expect.arrayContaining(["final_response", "wait", "new_context", "notes_write_file",
      "notes_read_file", "notes_list_files_by_prefix", "notes_search_contents", "enable_skill", "web_search", "exec", "update_progress"]));
    expect(nestedNames).toEqual(expect.arrayContaining(["run_shell", "memory_search", "spawn_subagent", "view_image", "view_pdf_file"]));
    // A script reads earlier outputs and replaces them without the model writing them out.
    expect(nestedNames).toEqual(expect.arrayContaining(["run_shell", "context_replace_calls"]));
    expect(directNames.filter((name) => nestedNames.includes(name))).toEqual([]);
    expect(responseTools.length + nestedTools.length).toBe(tools.length + 2);
    expect(directNames).toContain("search_tools");
  });

  it("offers exec and search_tools with strict schemas", () => {
    const { responseTools } = buildCodeModeToolSet(buildResponseTools(options, [], { allowLiveSyncTools: true }), 600);
    for (const name of ["exec", "search_tools"]) {
      const tool = responseTools.find((candidate): candidate is FunctionTool => candidate.type === "function" && candidate.name === name)!;
      const parameters = tool.parameters as { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean };
      expect(tool.strict).toBe(true);
      expect([...parameters.required].sort()).toEqual(Object.keys(parameters.properties).sort());
      expect(parameters.additionalProperties).toBe(false);
    }
  });

  it("documents warm tools in full and cold built-ins by summary in the prompt, and leaves skill tools to their prompt update", () => {
    const skillTool: FunctionTool = {
      type: "function",
      name: "google_drive__upload_file",
      description: "Upload a file to Google Drive. Supports folders.",
      strict: true,
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"], additionalProperties: false }
    };
    const tools = buildResponseTools({ ...options, scheduleTask: true }, [skillTool], { allowLiveSyncTools: true });
    const { responseTools, nestedTools } = buildCodeModeToolSet(tools, 600);
    const exec = responseTools.find((tool): tool is FunctionTool => tool.type === "function" && tool.name === "exec")!;
    const catalog = toolsPrompt(nestedTools, TOOL_CATALOG_PROMPT_REASON);

    expect(nestedTools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["run_shell", "list_live_sync_files", skillTool.name]));
    expect(toolsPrompt(nestedTools, WARM_TOOLS_PROMPT_REASON)).toContain("tools.run_shell(args:");
    expect(catalog).toContain("live_sync:\n- list_live_sync_files: List the task or project-context files");
    expect(catalog).toContain("subagents:\n- spawn_subagent: ");
    expect(catalog).not.toContain("run_shell");
    expect(catalog).not.toContain("google_drive");
    // exec only says where the tools are listed, so a change in them leaves its definition alone.
    expect(exec.description).not.toContain("list_live_sync_files");
    expect(exec.description).not.toContain("tools.run_shell(");
  });

  it("lists what enable_skill can load only when the turn offers enable_skill", () => {
    const loadable = [{ id: "typst", description: "Create PDF-only reports." }];
    const catalog = (canEnableSkills: boolean) => buildToolsPromptDeltas({ nestedTools: [], loadable, canEnableSkills })
      .map((delta) => delta.content).join("\n");

    expect(catalog(true)).toContain("- `typst`: Create PDF-only reports.");
    expect(catalog(false)).toBe("");
  });

  it("names the skills marked for lookup by kind, and describes them where search_tools is not offered", () => {
    const loadable = [
      { id: "typst", description: "Create PDF-only reports." },
      { id: "deep-ai-search", description: "Search the web in depth.", listedUnder: "web" },
      { id: "browser-use", description: "Automate websites.", listedUnder: "web" }
    ];
    const runShell = buildResponseTools(options, [], {}).filter((tool): tool is FunctionTool => toolName(tool) === "run_shell");
    const catalog = (nestedTools: FunctionTool[]) => buildToolsPromptDeltas({ nestedTools, loadable, canEnableSkills: true })
      .find((delta) => delta.reason === TOOL_CATALOG_PROMPT_REASON)!.content;

    expect(catalog(runShell)).toContain("- `typst`: Create PDF-only reports.");
    expect(catalog(runShell)).toContain("- web: `deep-ai-search`, `browser-use`");
    expect(catalog(runShell)).not.toContain("Search the web in depth.");
    expect(catalog([])).toContain("- `deep-ai-search`: Search the web in depth.");
  });

  it("documents the media viewers in the prompt and leaves out the PDF viewer when the model can't take PDFs", () => {
    const warmPrompt = (allowPdfFileTool: boolean) => toolsPrompt(
      buildCodeModeToolSet(buildResponseTools(options, [], { allowPdfFileTool }), 600).nestedTools, WARM_TOOLS_PROMPT_REASON
    );

    expect(warmPrompt(true)).toContain("tools.view_image(args:");
    expect(warmPrompt(true)).toContain("tools.view_pdf_file(args:");
    expect(warmPrompt(false)).toContain("tools.view_image(args:");
    expect(warmPrompt(false)).not.toContain("view_pdf_file");
  });

  it("always offers search_tools alongside exec", () => {
    const runShell = buildResponseTools(options, [], {}).filter((tool) => toolName(tool) === "run_shell");

    expect(buildCodeModeToolSet(runShell, 600).responseTools.map(toolName)).toEqual(["exec", "search_tools"]);
  });

  it("keeps only note writes direct while a checkpoint note is due", () => {
    const tools = buildResponseTools(options, [], { contextManagementVersion: "v2", contextRecoveryPhase: "needs_note" });

    expect(buildCodeModeToolSet(tools, 600)).toEqual({ responseTools: tools, nestedTools: [] });
  });

  it("leaves the tool list alone when nothing can move behind exec", () => {
    const tools = buildResponseTools(options, [], { contextManagementVersion: "v2", contextRecoveryPhase: "needs_reset" });

    expect(buildCodeModeToolSet(tools, 600)).toEqual({ responseTools: tools, nestedTools: [] });
  });

  it("moves list_lanes behind exec in swarm runs while keeping other swarm tools direct", () => {
    const tools = buildResponseTools(options, [], { swarmTools: "all" });
    const { responseTools, nestedTools } = buildCodeModeToolSet(tools, 600);
    const directNames = responseTools.map(toolName);
    const nestedNames = nestedTools.map((tool) => tool.name);

    expect(nestedNames).toContain("list_lanes");
    expect(directNames).not.toContain("list_lanes");
    expect(directNames).toEqual(expect.arrayContaining(["split", "diverge", "check", "steer", "stop", "resume", "share", "submit"]));
    expect(toolsPrompt(nestedTools, WARM_TOOLS_PROMPT_REASON)).toContain("tools.list_lanes(");
  });
});
