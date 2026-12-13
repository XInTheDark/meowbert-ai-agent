import { describe, expect, it } from "vitest";
import type { FunctionTool } from "openai/resources/responses/responses";
import {
  buildResponseTools,
  enableSkillArgumentsSchema,
  updateProgressArgumentsSchema
} from "@meowbert/run-executor/agent-tools/index";
import { buildCodeModeToolSet } from "@meowbert/run-executor/code-mode/code-mode-tools";
import { execArgumentsSchema } from "@meowbert/run-executor/code-mode/exec-tool";
import { BRIDGE_CORE_PROXY_TOOLS } from "@meowbert/run-executor/bridge/bridge-tool-catalog";

function codeModeToolsByName(newMessageOrganizationEnabled: boolean): Map<string, FunctionTool> {
  const tools = buildResponseTools(
    {
      webSearch: true,
      memorySearch: true,
      scheduleTask: false,
      subtasks: false,
      computerUse: false,
      enabledSkills: [],
      enabledSources: []
    },
    [],
    {
      allowFinalResponse: true,
      allowSendMessage: true,
      allowWaitTool: true,
      allowStopTask: true,
      allowPdfFileTool: true,
      allowPersistentShellSessions: true,
      useClaudeWebSearch: true,
      runShellMaxTimeoutSeconds: 45,
      newMessageOrganizationEnabled
    }
  );
  return new Map(
    buildCodeModeToolSet(tools, 45).responseTools
      .filter((tool): tool is FunctionTool => tool.type === "function")
      .map((tool) => [tool.name, tool])
  );
}

describe("bridge-tool-catalog executor contract alignment", () => {
  it("only advertises tools a code-mode turn offers directly and mirrors their exact parameter keys", () => {
    // One catalog serves runs with and without message organization, so it accepts every key the
    // organized tools take but requires only what the plain ones do, minus nullable keys: MCP
    // clients may omit those and dispatch fills them in.
    const plainTools = codeModeToolsByName(false);
    const organizedTools = codeModeToolsByName(true);

    expect(BRIDGE_CORE_PROXY_TOOLS.some((spec) => spec.meowbertToolName === "apply_patch")).toBe(false);

    for (const spec of BRIDGE_CORE_PROXY_TOOLS) {
      const plainTool = plainTools.get(spec.meowbertToolName!);
      const organizedTool = organizedTools.get(spec.meowbertToolName!);
      expect(plainTool, `Expected ${spec.meowbertToolName} among code-mode response tools`).toBeDefined();
      expect(organizedTool, `Expected ${spec.meowbertToolName} among organized code-mode response tools`).toBeDefined();

      const plainParams = (plainTool!.parameters ?? {}) as { properties?: Record<string, { type?: unknown }>; required?: string[] };
      const organizedParams = (organizedTool!.parameters ?? {}) as { properties?: Record<string, unknown> };
      const mcpParams = spec.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
      const mcpPropKeys = Object.keys(mcpParams.properties ?? {}).filter((key) => key !== "session_code").sort();
      const execPropKeys = Object.keys(organizedParams.properties ?? {}).sort();
      expect(mcpPropKeys).toEqual(execPropKeys);

      const mcpRequired = (mcpParams.required ?? []).filter((key) => key !== "session_code").sort();
      const execRequired = (plainParams.required ?? [])
        .filter((key) => ![plainParams.properties?.[key]?.type].flat().includes("null"))
        .sort();
      expect(mcpRequired).toEqual(execRequired);
    }
  });

  it("matches executor Zod validation for exec, update_progress, and enable_skill", () => {
    const byMcpName = new Map(BRIDGE_CORE_PROXY_TOOLS.map((spec) => [spec.mcpName, spec.inputSchema]));

    expect(Object.keys((byMcpName.get("meowbert_exec") as { properties: Record<string, unknown> }).properties)).toEqual(
      expect.arrayContaining(["session_code", "code", "timeout_seconds", "summary"])
    );
    expect(execArgumentsSchema.safeParse({ code: "return 1;", timeout_seconds: null, summary: null }).success).toBe(true);

    expect(Object.keys((byMcpName.get("meowbert_update_progress") as { properties: Record<string, unknown> }).properties)).toEqual(
      expect.arrayContaining(["session_code", "goal", "status", "steps"])
    );
    expect(updateProgressArgumentsSchema.safeParse({
      goal: "Ship bridge",
      status: "Testing schemas",
      steps: [{ title: "Verify contracts", status: "active", note: null }]
    }).success).toBe(true);

    expect(Object.keys((byMcpName.get("meowbert_enable_skill") as { properties: Record<string, unknown> }).properties)).toContain("skill");
    expect(enableSkillArgumentsSchema.safeParse({ skill: "docx" }).success).toBe(true);
  });
});
