import { z } from "zod";
import type { FunctionTool } from "openai/resources/responses/responses";
import { TASK_PROGRESS_MAX_STEPS } from "@meowbert/shared";

export const UPDATE_PROGRESS_TOOL_NAME = "update_progress";

const stepPatchSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  status: z.enum(["done", "active", "pending", "note"]),
  note: z.string().nullable(),
  parent_id: z.string().nullable(),
  refs: z.array(z.string()).max(12).nullable()
}).strict();

export const updateProgressArgumentsSchema = z.object({
  goal: z.string().nullable(),
  status: z.string().nullable(),
  upsert_steps: z.array(stepPatchSchema).max(TASK_PROGRESS_MAX_STEPS).nullable(),
  remove_step_ids: z.array(z.string()).max(TASK_PROGRESS_MAX_STEPS).nullable(),
  steps: z.array(stepPatchSchema).max(TASK_PROGRESS_MAX_STEPS).nullable(),
  reset: z.boolean().nullable()
}).strict();

const STEP_ITEM_SCHEMA = {
  type: "object",
  properties: {
    id: {
      type: ["string", "null"],
      description: "Short stable slug for updating this node later (e.g. \"scheduler-bug\"). Null derives one from title."
    },
    title: {
      type: "string",
      description: "Concise heading for this section or step."
    },
    status: {
      type: "string",
      enum: ["done", "active", "pending", "note"],
      description: "Use done/active/pending for work items, or note for reference context, constraints, or conclusions that are not checklist items."
    },
    note: {
      type: ["string", "null"],
      description: "High-signal summary of what you found, decided, changed, or are doing. Write naturally in plain sentences, paragraphs, or lists when helpful. Null keeps the existing note."
    },
    parent_id: {
      type: ["string", "null"],
      description: "Optional id of a top-level node to nest this item under. Null places it at the top level."
    },
    refs: {
      type: ["array", "null"],
      items: { type: "string" },
      maxItems: 12,
      description: "Optional file paths, URLs, or artifact names tied to this node. Null keeps existing refs."
    }
  },
  required: ["id", "title", "status", "note", "parent_id", "refs"],
  additionalProperties: false
};

// Called beside other tool calls, so keeping the task's Map current costs no turn of its own.
export const UPDATE_PROGRESS_TOOL: FunctionTool = {
  type: "function",
  name: UPDATE_PROGRESS_TOOL_NAME,
  description: [
    "Maintain the task's living Map across turns: what the task is about, where things stand, and the key sections, notes, or steps.",
    "One persistent Map carries over across turns so earlier findings and completed work stay useful alongside current progress. Prefer upsert_steps to add or update specific nodes without rewriting everything; use steps only to reorder or replace the full list, and set reset to true only when starting an unrelated map from scratch.",
    "Call this when you see the shape of the work, finish a piece, learn something important, or shift direction. Call with every field null to read the current Map back. Send it in parallel with other tool calls."
  ].join(" "),
  strict: true,
  parameters: {
    type: "object",
    properties: {
      goal: {
        type: ["string", "null"],
        description: "Short title for the task Map. Null keeps the current one."
      },
      status: {
        type: ["string", "null"],
        description: "Concise synthesis of where the task stands overall in natural prose. Null keeps the current one."
      },
      upsert_steps: {
        type: ["array", "null"],
        description: "Add or update nodes in place by id or title without touching other existing nodes. Null skips incremental upserts.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: STEP_ITEM_SCHEMA
      },
      remove_step_ids: {
        type: ["array", "null"],
        description: "Node ids to remove when obsolete. Null removes nothing.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: { type: "string" }
      },
      steps: {
        type: ["array", "null"],
        description: "Replace the entire ordered node list (use only when reordering or reorganizing the whole Map). Null keeps existing nodes.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: STEP_ITEM_SCHEMA
      },
      reset: {
        type: ["boolean", "null"],
        description: "Set true only to clear the existing Map and start a completely new one. Null or false preserves prior state."
      }
    },
    required: ["goal", "status", "upsert_steps", "remove_step_ids", "steps", "reset"],
    additionalProperties: false
  }
};
