import { describe, expect, it } from "vitest";
import { handleConversationOrganization, validateOrganizationFinalResponse } from "./conversation-organization.js";
import type { ToolDispatchState } from "../types.js";

function state(): ToolDispatchState {
  return {
    conversationItems: [],
    runPersistedItems: [],
    commandStep: 0,
    organization: {
      navigation: { enabled: true, active_leaf_message_id: null, progress: null, outline: null, map: null, turns: [], messages: [] },
      publicMessageIds: [],
      outline: null,
      graph: null,
      outlineChanged: false,
      mapChanged: false
    }
  };
}
const call = (name: string, args: unknown) => ({ type: "function_call" as const, call_id: "call-1", name, arguments: JSON.stringify(args) });

describe("organization completion boundary", () => {
  it("requires a summary only when enabled and concluding", () => {
    expect(() => validateOrganizationFinalResponse({}, { ...state(), organization: undefined })).not.toThrow();
    expect(() => validateOrganizationFinalResponse({ partial: true }, state())).not.toThrow();
    expect(() => validateOrganizationFinalResponse({}, state())).toThrow();
    expect(() => validateOrganizationFinalResponse({ summary: "Explain induction" }, state())).not.toThrow();
  });

  it("directs legacy organization tool calls to update_progress", () => {
    expect(() => handleConversationOrganization(call("update_conversation_outline", { markdown: "Hello" }), state())).toThrow("update_progress");
    expect(() => handleConversationOrganization(call("update_conversation_map", {}), state())).toThrow("update_progress");
  });
});
