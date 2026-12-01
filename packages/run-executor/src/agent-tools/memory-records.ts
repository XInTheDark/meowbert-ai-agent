import type { FunctionTool } from "openai/resources/responses/responses";
import {
  MEMORY_RECORD_KEY_MAX_CHARS,
  MEMORY_RECORD_SCOPES,
  MEMORY_RECORD_SOURCES,
  MEMORY_RECORD_TYPES,
  MEMORY_RECORD_VALUE_MAX_CHARS
} from "@meowbert/shared";
import { z } from "zod";

export const MEMORY_SET_TOOL_NAME = "memory_set";
export const MEMORY_RETIRE_TOOL_NAME = "memory_retire";
export const MEMORY_QUERY_TOOL_NAME = "memory_query";
export const MEMORY_RECORD_TOOL_NAMES = [MEMORY_SET_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME, MEMORY_QUERY_TOOL_NAME] as const;
export const MEMORY_RECORD_WRITE_TOOL_NAMES: readonly string[] = [MEMORY_SET_TOOL_NAME, MEMORY_RETIRE_TOOL_NAME];

export const MEMORY_QUERY_DEFAULT_LIMIT = 20;
const MEMORY_QUERY_MAX_LIMIT = 100;

const typeSchema = z.enum(MEMORY_RECORD_TYPES);
const scopeSchema = z.enum(MEMORY_RECORD_SCOPES);

export const memorySetArgumentsSchema = z.object({
  key: z.string().min(1).max(MEMORY_RECORD_KEY_MAX_CHARS * 2),
  scope: scopeSchema,
  type: typeSchema.nullable(),
  value: z.string().max(MEMORY_RECORD_VALUE_MAX_CHARS * 2).nullable(),
  pinned: z.boolean().nullable(),
  source: z.enum(MEMORY_RECORD_SOURCES),
  source_detail: z.string().nullable(),
  link: z.string().nullable()
});

export const memoryRetireArgumentsSchema = z.object({
  key: z.string().min(1).max(MEMORY_RECORD_KEY_MAX_CHARS * 2),
  scope: scopeSchema,
  reason: z.string().min(1)
});

export const memoryQueryArgumentsSchema = z.object({
  query: z.string().nullable(),
  scope: z.enum([...MEMORY_RECORD_SCOPES, "all"]).nullable(),
  types: z.array(typeSchema).nullable(),
  keys: z.array(z.string()).nullable(),
  include_inactive: z.boolean().nullable(),
  limit: z.number().int().min(1).max(MEMORY_QUERY_MAX_LIMIT).nullable()
});

const SCOPE_DESCRIPTION = "workspace: holds for every project. project: holds for this project. task: holds only for this task.";

export const MEMORY_SET_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_SET_TOOL_NAME,
  description: [
    "Save a settled point as a Memory record, or change one. A key names one point within its scope; setting an existing key replaces its value and keeps the old version in history.",
    "Use records for short points that later runs must not miss or contradict: decisions, the user's instructions, constraints, resources, facts, procedures, approaches ruled out, open questions.",
    "Longer explanations belong in a topic file, linked from the record."
  ].join(" "),
  strict: true,
  parameters: {
    type: "object",
    properties: {
      key: { type: "string", description: "Short stable name such as `release-branch` or `api.rate-limit`: lowercase words joined by dashes, dots or underscores." },
      scope: { type: "string", enum: [...MEMORY_RECORD_SCOPES], description: SCOPE_DESCRIPTION },
      type: { type: ["string", "null"], enum: [...MEMORY_RECORD_TYPES, null], description: "Required for a new key; null keeps the current type." },
      value: { type: ["string", "null"], description: `The point itself in one or two sentences, at most ${MEMORY_RECORD_VALUE_MAX_CHARS} characters. Required for a new key; null keeps the current value.` },
      pinned: { type: ["boolean", "null"], description: "Pinned records are shown to every run. Null keeps the current setting; a new record is pinned unless it is a fact, procedure or open question." },
      source: { type: "string", enum: [...MEMORY_RECORD_SOURCES], description: "user: the user said or decided it. task: you concluded it from your work. check: a test, run or measurement showed it." },
      source_detail: { type: ["string", "null"], description: "Where it came from, such as the user's words or the check that showed it." },
      link: { type: ["string", "null"], description: "A Memory file or URL with the detail. Null keeps the current link; an empty string removes it." }
    },
    required: ["key", "scope", "type", "value", "pinned", "source", "source_detail", "link"],
    additionalProperties: false
  }
};

export const MEMORY_RETIRE_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_RETIRE_TOOL_NAME,
  description: "Retire a Memory record that no longer holds. It leaves the pinned list and default queries but stays in history with the reason.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      key: { type: "string", description: "The record's key." },
      scope: { type: "string", enum: [...MEMORY_RECORD_SCOPES], description: "The scope the record is in." },
      reason: { type: "string", description: "Why it no longer holds." }
    },
    required: ["key", "scope", "reason"],
    additionalProperties: false
  }
};

export const MEMORY_QUERY_TOOL: FunctionTool = {
  type: "function",
  name: MEMORY_QUERY_TOOL_NAME,
  description: "Find Memory records in this workspace, project and task. A query matches by meaning and by words; with no query, records are listed by key. Use keys with include_inactive to see how a point changed.",
  strict: true,
  parameters: {
    type: "object",
    properties: {
      query: { type: ["string", "null"], description: "What you are looking for, or null to list." },
      scope: { type: ["string", "null"], enum: [...MEMORY_RECORD_SCOPES, "all", null], description: "Limit to one scope; null for all." },
      types: { type: ["array", "null"], items: { type: "string", enum: [...MEMORY_RECORD_TYPES] }, description: "Limit to these types; null for all." },
      keys: { type: ["array", "null"], items: { type: "string" }, description: "Exact keys to read; null for any." },
      include_inactive: { type: ["boolean", "null"], description: "Also return superseded and retired versions." },
      limit: { type: ["number", "null"], description: `Most records to return, up to ${MEMORY_QUERY_MAX_LIMIT}; null for ${MEMORY_QUERY_DEFAULT_LIMIT}.` }
    },
    required: ["query", "scope", "types", "keys", "include_inactive", "limit"],
    additionalProperties: false
  }
};

export const MEMORY_RECORD_TOOLS: FunctionTool[] = [MEMORY_SET_TOOL, MEMORY_RETIRE_TOOL, MEMORY_QUERY_TOOL];
