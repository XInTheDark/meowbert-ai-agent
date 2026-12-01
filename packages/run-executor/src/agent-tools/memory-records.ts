import type { FunctionTool } from "openai/resources/responses/responses";
import { MEMORY_RECORD_KEY_MAX_CHARS, MEMORY_RECORD_SCOPES, MEMORY_RECORD_VALUE_MAX_CHARS } from "@meowbert/shared";
import { z } from "zod";

export const MEMORY_SET_TOOL_NAME = "memory_set";
export const MEMORY_RETIRE_TOOL_NAME = "memory_retire";
export const MEMORY_QUERY_TOOL_NAME = "memory_query";
export const MEMORY_RECORD_TOOL_NAMES = [MEMORY_SET_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_QUERY_TOOL_NAME] as const;
export const MEMORY_RECORD_WRITE_TOOL_NAMES: readonly string[] = [MEMORY_SET_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME];

export const MEMORY_QUERY_DEFAULT_LIMIT = 20;
const MEMORY_QUERY_MAX_LIMIT = 100;

const scopeSchema = z.enum(MEMORY_RECORD_SCOPES);

export const memorySetArgumentsSchema = z.object({
  key: z.string().min(1).max(MEMORY_RECORD_KEY_MAX_CHARS * 2),
  scope: scopeSchema,
  value: z.string().max(MEMORY_RECORD_VALUE_MAX_CHARS * 2).nullable(),
  pinned: z.boolean().nullable(),
  source: z.string().min(1),
  link: z.string().nullable(),
  owner: z.string().nullable()
});

export const memoryRetireArgumentsSchema = z.object({
  key: z.string().min(1).max(MEMORY_RECORD_KEY_MAX_CHARS * 2),
  scope: scopeSchema,
  reason: z.string().min(1)
});

export const memoryQueryArgumentsSchema = z.object({
  query: z.string().nullable(),
  scope: z.enum([...MEMORY_RECORD_SCOPES, "all"]).nullable(),
  keys: z.array(z.string()).nullable(),
  include_inactive: z.boolean().nullable(),
  limit: z.number().int().min(1).max(MEMORY_QUERY_MAX_LIMIT).nullable()
});

const SCOPE_DESCRIPTION = "workspace: holds for every project. project: holds for this project. task: holds only for this task. swarm: the board shared by this Agent Swarm's leader and lanes.";

export const MEMORY_SET_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_SET_TOOL_NAME,
  description: [
    "Save a settled point as a Memory record, or change one. A key names one point within its scope; setting an existing key with a new value keeps the old version in history.",
    "Use records for short points that later runs must not miss or contradict, such as decisions, the user's instructions, constraints, resources, and approaches ruled out.",
    "In an Agent Swarm, swarm records are the board: the parts of the work, decisions and agreements the leader and lanes share. Give each part an owner, keep its value current as it progresses, and retire it when it is finished.",
    "Longer explanations belong in a file, linked from the record."
  ].join(" "),
  strict: true,
  parameters: {
    type: "object",
    properties: {
      key: { type: "string", description: "Short stable name such as `release-branch` or `api.rate-limit`: lowercase words joined by dashes, dots or underscores." },
      scope: { type: "string", enum: [...MEMORY_RECORD_SCOPES], description: SCOPE_DESCRIPTION },
      value: { type: ["string", "null"], description: `The point itself in one or two sentences, at most ${MEMORY_RECORD_VALUE_MAX_CHARS} characters. Required for a new key; null keeps the current value.` },
      pinned: { type: ["boolean", "null"], description: "Pinned records are shown to every run in their scope; pin what must never be missed and leave background detail unpinned. Required for a new key; null keeps the current setting." },
      source: { type: "string", description: "Where the point came from, such as the user's words, your own work, or the check that showed it." },
      link: { type: ["string", "null"], description: "A file or URL with the detail. Null keeps the current link; an empty string removes it." },
      owner: { type: ["string", "null"], description: "Swarm records only: a lane_id, \"me\", or \"none\" to clear it. Null keeps the current owner." }
    },
    required: ["key", "scope", "value", "pinned", "source", "link", "owner"],
    additionalProperties: false
  }
};

export const MEMORY_RETIRE_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_RETIRE_TOOL_NAME,
  description: "Retire a Memory record that no longer holds, or a swarm record whose work is finished. It leaves the pinned list and default queries but stays in history with the reason.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      key: { type: "string", description: "The record's key." },
      scope: { type: "string", enum: [...MEMORY_RECORD_SCOPES], description: "The scope the record is in." },
      reason: { type: "string", description: "Why it no longer holds, or what came of the work." }
    },
    required: ["key", "scope", "reason"],
    additionalProperties: false
  }
};

export const MEMORY_QUERY_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_QUERY_TOOL_NAME,
  description: "Find Memory records you can see: this workspace's, this project's, this task's and, in an Agent Swarm, the swarm's. A query matches by meaning and by words; with no query, records are listed by key. Use keys with include_inactive to see how a point changed.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      query: { type: ["string", "null"], description: "What you are looking for, or null to list." },
      scope: { type: ["string", "null"], enum: [...MEMORY_RECORD_SCOPES, "all", null], description: "Limit to one scope; null for all." },
      keys: { type: ["array", "null"], items: { type: "string" }, description: "Exact keys to read; null for any." },
      include_inactive: { type: ["boolean", "null"], description: "Also return superseded and retired versions." },
      limit: { type: ["number", "null"], description: `Most records to return, up to ${MEMORY_QUERY_MAX_LIMIT}; null for ${MEMORY_QUERY_DEFAULT_LIMIT}.` }
    },
    required: ["query", "scope", "keys", "include_inactive", "limit"],
    additionalProperties: false
  }
};

export const MEMORY_RECORD_TOOLS: FunctionTool[] = [MEMORY_SET_TOOL, MEMORY_RETIRE_TOOL, MEMORY_QUERY_TOOL];
