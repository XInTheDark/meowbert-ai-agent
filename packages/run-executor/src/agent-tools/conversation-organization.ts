import type { FunctionTool } from "openai/resources/responses/responses";

const nullableString = { type: ["string", "null"] };

// The task's living Map is maintained live through update_progress; the separate post-turn outline
// and graph tools are retired.
export const ORGANIZATION_TOOL_NAMES: string[] = [];
export const ORGANIZATION_TOOLS: FunctionTool[] = [];

export function withOrganizationFinalResponse(tool: FunctionTool): FunctionTool {
  const parameters = tool.parameters as { properties: Record<string, unknown>; required: string[] };
  return {
    ...tool,
    parameters: {
      ...tool.parameters,
      properties: {
        ...parameters.properties,
        summary: {
          type: ["string", "null"],
          description: "Plain-text one-line summary of the exchange, max 160 characters. Required for the concluding segment; null for partial segments."
        }
      },
      required: [...parameters.required, "summary"]
    }
  };
}

export function withOrganizationHistory(tool: FunctionTool): FunctionTool {
  const parameters = tool.parameters as { properties: Record<string, unknown>; required: string[] };
  return {
    ...tool,
    description: "Read public conversation messages with stable IDs or the task navigation state. Null task_id means this task. Paginate with next_cursor; use message_ids for exact messages. Also lists the files the task produced, relative to the project root.",
    parameters: {
      ...tool.parameters,
      properties: {
        ...parameters.properties,
        task_id: { ...nullableString, description: "Task UUID, or null for this conversation." },
        view: { type: ["string", "null"], enum: ["messages", "navigation", null] },
        cursor: nullableString,
        branch_leaf_id: nullableString,
        message_ids: { type: ["array", "null"], items: { type: "string" } }
      },
      required: [...parameters.required, "view", "cursor", "branch_leaf_id", "message_ids"]
    }
  };
}
