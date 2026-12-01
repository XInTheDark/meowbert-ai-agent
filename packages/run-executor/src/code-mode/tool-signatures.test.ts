import { describe, expect, it } from "vitest";
import type { FunctionTool } from "openai/resources/responses/responses";
import { renderToolSignature } from "./tool-signatures.js";

function tool(parameters: Record<string, unknown>): FunctionTool {
  return { type: "function", name: "lookup", description: "Look something up.", strict: false, parameters };
}

describe("renderToolSignature", () => {
  it("marks every parameter optional when the schema lists none as required", () => {
    const signature = renderToolSignature(tool({ type: "object", properties: { query: { type: "string" }, limit: { type: "number" } } }));
    expect(signature).toContain("query?: string");
    expect(signature).toContain("limit?: number");
  });

  it("marks only the parameters left out of required as optional", () => {
    const signature = renderToolSignature(tool({ type: "object", properties: { query: { type: "string" }, limit: { type: "number" } }, required: ["query"] }));
    expect(signature).toContain("query: string");
    expect(signature).toContain("limit?: number");
  });
});
