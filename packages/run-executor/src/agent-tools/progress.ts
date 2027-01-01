import { z } from "zod";
import type { FunctionTool } from "openai/resources/responses/responses";
import {
  TASK_PROGRESS_MAX_MILESTONES,
  TASK_PROGRESS_MAX_STATE_SECTIONS,
  TASK_PROGRESS_MAX_STEPS
} from "@meowbert/shared";

export const UPDATE_PROGRESS_TOOL_NAME = "update_progress";

const stepPatchSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  status: z.enum(["done", "active", "pending"]),
  note: z.string().nullable(),
  parent_id: z.string().nullable(),
  refs: z.array(z.string()).max(12).nullable()
}).strict();

const stateSectionPatchSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  body: z.string().nullable(),
  refs: z.array(z.string()).max(12).nullable()
}).strict();

const milestonePatchSchema = z.object({
  id: z.string().nullable(),
  title: z.string(),
  summary: z.string().nullable(),
  refs: z.array(z.string()).max(12).nullable()
}).strict();

export const updateProgressArgumentsSchema = z.object({
  goal: z.string().nullable(),
  status: z.string().nullable(),
  upsert_state: z.array(stateSectionPatchSchema).max(TASK_PROGRESS_MAX_STATE_SECTIONS).nullable(),
  remove_state_ids: z.array(z.string()).max(TASK_PROGRESS_MAX_STATE_SECTIONS).nullable(),
  upsert_milestones: z.array(milestonePatchSchema).max(TASK_PROGRESS_MAX_MILESTONES).nullable(),
  remove_milestone_ids: z.array(z.string()).max(TASK_PROGRESS_MAX_MILESTONES).nullable(),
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
      description: "Short stable slug for updating this step later (e.g. \"run-probe\"). Null derives one from title."
    },
    title: {
      type: "string",
      description: "Concise heading for this current work step."
    },
    status: {
      type: "string",
      enum: ["done", "active", "pending"],
      description: "Status of this current work item: active (happening now), pending (up next), or done."
    },
    note: {
      type: ["string", "null"],
      description: "High-signal detail on what is being done, checked, or produced in this step. Null keeps the existing note."
    },
    parent_id: {
      type: ["string", "null"],
      description: "Optional id of a top-level step to nest this item under. Null places it at the top level."
    },
    refs: {
      type: ["array", "null"],
      items: { type: "string" },
      maxItems: 12,
      description: "Optional file paths, URLs, or artifact names tied to this step. Null keeps existing refs."
    }
  },
  required: ["id", "title", "status", "note", "parent_id", "refs"],
  additionalProperties: false
};

const STATE_SECTION_SCHEMA = {
  type: "object",
  properties: {
    id: {
      type: ["string", "null"],
      description: "Short stable slug for updating this state section in place (e.g. \"findings\", \"current-state\", \"open-questions\"). Null derives one from title."
    },
    title: {
      type: "string",
      description: "Heading for this living state section (e.g. \"Current state\", \"Key findings\", \"Decisions\", \"Open questions\")."
    },
    body: {
      type: ["string", "null"],
      description: "Synthesized Markdown capturing the current truth for this topic (paragraphs, lists, key numbers, decisions, or #message-<uuid> links). Replace outdated facts in place rather than appending a raw log. Null keeps the existing body."
    },
    refs: {
      type: ["array", "null"],
      items: { type: "string" },
      maxItems: 12,
      description: "Optional key file paths, branches, URLs, or artifacts tied to this state section. Null keeps existing refs."
    }
  },
  required: ["id", "title", "body", "refs"],
  additionalProperties: false
};

const MILESTONE_ITEM_SCHEMA = {
  type: "object",
  properties: {
    id: {
      type: ["string", "null"],
      description: "Short stable slug for this milestone. Null derives one from title."
    },
    title: {
      type: "string",
      description: "Brief headline for a completed phase or turning point."
    },
    summary: {
      type: ["string", "null"],
      description: "One or two concise sentences on the outcome. Null keeps the existing summary."
    },
    refs: {
      type: ["array", "null"],
      items: { type: "string" },
      maxItems: 12,
      description: "Optional key files, commits, or artifacts from this milestone. Null keeps existing refs."
    }
  },
  required: ["id", "title", "summary", "refs"],
  additionalProperties: false
};

// Called beside other tool calls, so keeping the task's Map current costs no turn of its own.
export const UPDATE_PROGRESS_TOOL: FunctionTool = {
  type: "function",
  name: UPDATE_PROGRESS_TOOL_NAME,
  description: [
    "Maintain the task's living Map across turns: current ongoing work, synthesized task state, and compact milestones.",
    "Use status and steps (via upsert_steps or steps) for what is happening right now, upsert_state for the evolving truth of the task (findings, decisions, current system state, open questions, key files) updated in place, and upsert_milestones for a brief chronological trail of completed phases.",
    "Replacing steps updates only the current plan without clearing state or milestones; set reset to true only when starting an unrelated Map from scratch. Call with every field null to read the current Map back. Send it in parallel with other tool calls."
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
        description: "Concise 1-3 sentence snapshot of where the task stands right now. Null keeps the current one."
      },
      upsert_state: {
        type: ["array", "null"],
        description: "Add or update living Task State sections in place by id or title (findings, current state, decisions, open questions). Null leaves state unchanged.",
        maxItems: TASK_PROGRESS_MAX_STATE_SECTIONS,
        items: STATE_SECTION_SCHEMA
      },
      remove_state_ids: {
        type: ["array", "null"],
        description: "State section ids to remove when no longer relevant. Null removes nothing.",
        maxItems: TASK_PROGRESS_MAX_STATE_SECTIONS,
        items: { type: "string" }
      },
      upsert_milestones: {
        type: ["array", "null"],
        description: "Record or refine compact chronological milestones for completed phases or major turning points. Null leaves milestones unchanged.",
        maxItems: TASK_PROGRESS_MAX_MILESTONES,
        items: MILESTONE_ITEM_SCHEMA
      },
      remove_milestone_ids: {
        type: ["array", "null"],
        description: "Milestone ids to remove when obsolete. Null removes nothing.",
        maxItems: TASK_PROGRESS_MAX_MILESTONES,
        items: { type: "string" }
      },
      upsert_steps: {
        type: ["array", "null"],
        description: "Add or update current execution steps in place by id or title without touching other steps. Null skips incremental step upserts.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: STEP_ITEM_SCHEMA
      },
      remove_step_ids: {
        type: ["array", "null"],
        description: "Step ids to remove when obsolete. Null removes nothing.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: { type: "string" }
      },
      steps: {
        type: ["array", "null"],
        description: "Replace the current execution step list (e.g. when starting a new phase) while preserving state and milestones. Null keeps existing steps.",
        maxItems: TASK_PROGRESS_MAX_STEPS,
        items: STEP_ITEM_SCHEMA
      },
      reset: {
        type: ["boolean", "null"],
        description: "Set true only to clear the entire Map (goal, status, steps, state, milestones) and start over. Null or false preserves prior state."
      }
    },
    required: [
      "goal",
      "status",
      "upsert_state",
      "remove_state_ids",
      "upsert_milestones",
      "remove_milestone_ids",
      "upsert_steps",
      "remove_step_ids",
      "steps",
      "reset"
    ],
    additionalProperties: false
  }
};
