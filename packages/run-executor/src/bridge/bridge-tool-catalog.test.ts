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
