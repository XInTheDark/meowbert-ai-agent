import { describe, expect, it } from "vitest";
import { COMPUTER_RESPONSE_FUNCTION_TOOLS } from "../computer/computer-tools.js";
import { ORGANIZATION_TOOLS } from "./conversation-organization.js";
import { HOST_SHELL_TOOL } from "./host-shell.js";
import { CONTEXT_V2_FUNCTION_TOOLS, INIT_SANDBOX_TOOL, RESPONSE_FUNCTION_TOOLS, SEARCH_WEB_TOOL } from "./function-tools.js";
import { UPDATE_PROGRESS_TOOL } from "./progress.js";
import { buildSwarmFunctionTools } from "./swarm.js";
import { TASK_SCHEDULING_TOOL_GROUP_ID } from "./tool-groups.js";
import { isPlacedBuiltInTool, resolveToolPlacement } from "./tool-placement.js";

describe("tool placement", () => {
  it("places every built-in function tool, so none reaches the model without a listing", () => {
    const builtIn = [
      ...RESPONSE_FUNCTION_TOOLS, ...CONTEXT_V2_FUNCTION_TOOLS, ...COMPUTER_RESPONSE_FUNCTION_TOOLS, ...ORGANIZATION_TOOLS,
      ...buildSwarmFunctionTools("all"), UPDATE_PROGRESS_TOOL, INIT_SANDBOX_TOOL, SEARCH_WEB_TOOL, HOST_SHELL_TOOL
    ];

    expect(builtIn.map((tool) => tool.name).filter((name) => !isPlacedBuiltInTool(name))).toEqual([]);
  });

  it("groups a skill's tools under the skill and a loaded group's tools under the ID that loads it", () => {
    expect(resolveToolPlacement("google_workspace__upload_file")).toEqual({ tier: "cold", group: "google_workspace" });
    expect(resolveToolPlacement("schedule_task")).toEqual({ tier: "cold", group: TASK_SCHEDULING_TOOL_GROUP_ID });
  });

  it("keeps a tool nobody placed direct, where it still has its full definition", () => {
    expect(resolveToolPlacement("brand_new_tool")).toEqual({ tier: "direct" });
  });
});
