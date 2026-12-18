import { describe, expect, it } from "vitest";
import { listBridgeMcpTools } from "./bridge-tool-catalog.js";

describe("bridge final_response schema", () => {
  it("lets bridge agents send the conversation organization fields without requiring them", () => {
    const tool = listBridgeMcpTools("standard").find((spec) => spec.mcpName === "meowbert_final_response");
    const schema = tool!.inputSchema as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(["summary", "outline_review"]));
    expect(schema.required).not.toContain("summary");
    expect(schema.required).not.toContain("outline_review");
  });
});

describe("bridge tool schemas", () => {
  it("does not make MCP clients send nullable arguments", () => {
    const tool = listBridgeMcpTools("standard").find((spec) => spec.mcpName === "meowbert_search_tools");
    expect((tool!.inputSchema as { required: string[] }).required).toEqual(["session_code"]);
  });

  it("can omit meowbert_start and session_code for header-bound ACP sessions", () => {
    const tools = listBridgeMcpTools("standard", { omitSessionCode: true, omitStartTool: true });
    expect(tools.some((spec) => spec.mcpName === "meowbert_start")).toBe(false);
    for (const tool of tools) {
      const schema = tool.inputSchema as { properties: Record<string, unknown>; required: string[] };
      expect(schema.properties).not.toHaveProperty("session_code");
      expect(schema.required).not.toContain("session_code");
    }
  });
});
