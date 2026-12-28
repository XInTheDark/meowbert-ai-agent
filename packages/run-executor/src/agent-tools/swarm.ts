import { z } from "zod";
import type { FunctionTool } from "openai/resources/responses/responses";
import { CHOSEN_MODEL_ROUTE_EFFORTS, REVIEW_EFFORT_LEVELS, REVIEW_PRIORITIES, reviewEffortSchema, reviewFindingSchema, type PlatformModelRouter } from "@meowbert/shared";
import { SHARE_SCOPES } from "../agent-swarm/lane-types.js";

// Every forked swarm agent, leader and lanes alike, is offered the same swarm tools so a fork's tools
// array matches its parent's; who may call what is checked when the call is dispatched. Check lanes
// are fresh, not forks, and only get submit.
export const SPLIT_TOOL_NAME = "split";
export const DIVERGE_TOOL_NAME = "diverge";
export const CHECK_TOOL_NAME = "check";
export const STEER_TOOL_NAME = "steer";
export const STOP_LANE_TOOL_NAME = "stop";
export const RESUME_TOOL_NAME = "resume";
export const LIST_LANES_TOOL_NAME = "list_lanes";
export const SHARE_TOOL_NAME = "share";
export const SUBMIT_TOOL_NAME = "submit";
export const SWARM_TOOL_NAMES = [
  SPLIT_TOOL_NAME,
  DIVERGE_TOOL_NAME,
  CHECK_TOOL_NAME,
  STEER_TOOL_NAME,
  STOP_LANE_TOOL_NAME,
  RESUME_TOOL_NAME,
  LIST_LANES_TOOL_NAME,
  SHARE_TOOL_NAME,
  SUBMIT_TOOL_NAME
] as const;

// Which swarm tools a run is offered: forked agents get all of them, Check lanes only submit.
export type SwarmToolSet = "all" | "check";

export function isSwarmToolName(name: string): boolean {
  return (SWARM_TOOL_NAMES as readonly string[]).includes(name);
}

export const SPLIT_LANE_CONTEXT_MODES = ["fork", "fresh"] as const;
export type SplitLaneContextMode = (typeof SPLIT_LANE_CONTEXT_MODES)[number];

const laneTitle = z.string().trim().min(1).max(200);
const laneId = z.string().uuid();
// Present only when the swarm has a model router; null keeps the parent's model.
const laneModel = {
  model: z.string().trim().min(1).nullable().optional(),
  effort: z.enum(CHOSEN_MODEL_ROUTE_EFFORTS).nullable().optional()
};

export const splitArgumentsSchema = z.object({
  lanes: z.array(z.object({
    title: laneTitle,
    direction: z.string().trim().min(1).max(4_000).nullable(),
    weight: z.number().positive().nullable(),
    context: z.enum(SPLIT_LANE_CONTEXT_MODES).nullable().optional(),
    board_keys: z.array(z.string().trim().min(1)).max(20).nullable().optional(),
    ...laneModel
  })).min(1),
  spine_path: z.string().trim().min(1).nullable(),
  wait: z.boolean().nullable().optional()
});

export const divergeArgumentsSchema = z.object({
  question: z.string().trim().min(1).max(8_000),
  lanes: z.array(z.object({
    title: laneTitle,
    direction: z.string().trim().min(1).max(4_000).nullable(),
    context: z.enum(SPLIT_LANE_CONTEXT_MODES).nullable().optional(),
    ...laneModel
  })).min(1),
  wait: z.boolean().nullable().optional()
});

export const checkArgumentsSchema = z.object({
  draft: z.string().trim().min(1),
  files: z.array(z.string().trim().min(1)),
  focus: z.string().trim().min(1).max(4_000).nullable(),
  review_effort: reviewEffortSchema.nullish(),
  wait: z.boolean().nullable().optional(),
  ...laneModel
});

export const steerArgumentsSchema = z.object({
  lane_id: laneId,
  message: z.string().trim().min(1).max(8_000),
  urgent: z.boolean().nullable().optional()
});

export const stopLaneArgumentsSchema = z.object({
  lane_id: laneId,
  discard: z.boolean()
});

export const resumeArgumentsSchema = z.object({
  lane_id: laneId,
  message: z.string().trim().min(1).max(8_000),
  extra_tokens: z.number().int().positive().nullable(),
  wait: z.boolean().nullable().optional()
});

export const listLanesArgumentsSchema = z.object({});

export const shareArgumentsSchema = z.object({
  text: z.string().trim().min(1).max(2_000),
  scope: z.enum(SHARE_SCOPES),
  wake_parent: z.boolean().nullable().optional(),
  urgent: z.boolean().nullable().optional()
}).refine((value) => !(value.scope === "siblings" && value.wake_parent === true), {
  message: "wake_parent cannot be true when scope is \"siblings\"."
});

export const submitArgumentsSchema = z.object({
  summary: z.string().trim().min(1),
  decisions: z.array(z.object({
    choice: z.string().trim().min(1),
    reason: z.string().trim().min(1),
    would_change_if: z.string().trim().min(1)
  })).nullable(),
  findings: z.array(reviewFindingSchema).nullable(),
  files: z.array(z.string().trim().min(1))
});

function tool(name: string, description: string, properties: Record<string, unknown>): FunctionTool {
  return { type: "function", name, description, strict: true,
    parameters: { type: "object", properties, required: Object.keys(properties), additionalProperties: false } };
}

function strictObject(properties: Record<string, unknown>): Record<string, unknown> {
  return { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
}

const laneIdProperty = { type: "string", description: "The lane_id from split, diverge, check or your lane results." };

// With a router, each lane entry can pick its model from the router's targets, and its reasoning
// effort when the router allows that. The leader and its forks build the same tools from the same
// router, so their tools arrays still match.
function modelChoiceProperties(router: PlatformModelRouter | null, freshOnly = false): Record<string, unknown> {
  if (!router) return {};
  const options = router.models.map((target) => `- ${target.id}: ${target.description}`).join("\n");
  const defaultHint = freshOnly
    ? "Model this lane runs on; null for your own model. A different model widens a diverge or makes a more independent Check:"
    : "Model this lane runs on; null for your own model, which shares your cache and is usually best. A different model widens a diverge or makes a more independent Check:";
  return {
    model: {
      type: ["string", "null"],
      enum: [...router.models.map((target) => target.id), null],
      description: `${defaultHint}\n${options}`
    },
    ...(router.allowReasoningEffort ? {
      effort: {
        type: ["string", "null"],
        enum: [...CHOSEN_MODEL_ROUTE_EFFORTS, null],
        description: "Reasoning effort for a lane on a picked model; null for a balanced default."
      }
    } : {})
  };
}

function buildSplitTool(router: PlatformModelRouter | null, freshOnly = false): FunctionTool {
  const description = freshOnly
    ? "Start lanes that each take a different, concrete part of the work. Each lane starts with a fresh conversation and does not inherit your history — put everything it needs in direction, spine_path, board_keys, or files. Must be your last tool call in the response. By default (wait true or null) your turn ends and you resume once all lanes submit; pass wait false to keep working while they run."
    : "Start lanes that each take a different, concrete part of the work. By default (context \"fork\" or null) each lane inherits everything you know and shares your cache; pass context \"fresh\" for self-contained work that only needs its direction, spine, and files. Must be your last tool call in the response. By default (wait true or null) your turn ends and you resume once all lanes submit; pass wait false to keep working while they run.";
  return tool(SPLIT_TOOL_NAME, description, {
    lanes: {
      type: "array",
      minItems: 1,
      items: strictObject({
        title: { type: "string", description: "The part this lane owns, in a few words." },
        direction: { type: ["string", "null"], description: "What the lane should do and deliver, beyond what the title says." },
        weight: { type: ["number", "null"], description: "Relative share of the budget when budgets are on; null for an equal share." },
        ...(freshOnly ? {} : {
          context: {
            type: ["string", "null"],
            enum: [...SPLIT_LANE_CONTEXT_MODES, null],
            description: "How this lane starts: \"fork\" (default when null) inherits your conversation and cache; \"fresh\" starts an empty conversation from only its direction, spine, board records, and files named by full path — cheaper for self-contained subtasks or a different model."
          }
        }),
        board_keys: { type: ["array", "null"], items: { type: "string" }, description: "Keys of swarm records (the board) this lane takes on; the lane becomes their owner. Null for none." },
        ...modelChoiceProperties(router, freshOnly)
      })
    },
    spine_path: { type: ["string", "null"], description: "Path of the spine file you wrote for a split deliverable; null when there is none." },
    wait: { type: ["boolean", "null"], description: "Whether to pause your turn now until your lanes finish (default true when null). Pass false to keep working in parallel while they run; finished lane results arrive between your steps, or call wait with their lane_ids to pause for them later." }
  });
}

function buildDivergeTool(router: PlatformModelRouter | null, freshOnly = false): FunctionTool {
  const description = freshOnly
    ? "Start lanes that each answer the same question independently in a fresh context (they do not inherit your conversation or see each other), then compare their answers. Put all necessary background and full file paths in question (each lane runs in its own task directory). For judgment calls worth about three times the cost; at least one lane is always undirected. Must be your last tool call. By default (wait true or null) your turn ends and you resume once all lanes submit; pass wait false to keep working while they answer."
    : "Fork lanes that each answer the same question independently and cannot see each other, then compare their answers. By default (context \"fork\" or null) each lane inherits your conversation and cache; pass context \"fresh\" for an unanchored lane that sees only question and any files named by full path in it (each lane runs in its own task directory). For judgment calls worth about three times the cost; at least one lane is always undirected. Must be your last tool call. By default (wait true or null) your turn ends and you resume once all lanes submit; pass wait false to keep working while they answer.";
  return tool(DIVERGE_TOOL_NAME, description, {
    question: { type: "string", description: "The question every lane answers, with what a full answer contains." },
    lanes: {
      type: "array",
      minItems: 1,
      items: strictObject({
        title: { type: "string", description: "A short name for this answer." },
        direction: { type: ["string", "null"], description: "An angle to take, or null to answer with no steer." },
        ...(freshOnly ? {} : {
          context: {
            type: ["string", "null"],
            enum: [...SPLIT_LANE_CONTEXT_MODES, null],
            description: "How this lane starts: \"fork\" (default when null) inherits your conversation and cache; \"fresh\" starts an empty conversation from only question and any files named by full path in it — useful for unanchored exploration or a different model."
          }
        }),
        ...modelChoiceProperties(router, freshOnly)
      })
    },
    wait: { type: ["boolean", "null"], description: "Whether to pause your turn now until the answers are in (default true when null). Pass false to keep working while they answer; their results arrive between your steps, or call wait with their lane_ids to pause for them later." }
  });
}

function buildCheckTool(router: PlatformModelRouter | null, freshOnly = false): FunctionTool {
  return tool(CHECK_TOOL_NAME, "Hand a deliverable to a fresh reviewer that sees the user's messages, the draft and its files, but none of your reasoning. By default (wait true or null) your turn ends and you resume with its findings; pass wait false to keep working while it reviews.", {
    draft: { type: "string", description: "The reply or deliverable as you would send it." },
    files: { type: "array", items: { type: "string" }, description: "Paths of the deliverable's files." },
    focus: { type: ["string", "null"], description: "Anything the reviewer should look at first; null for none." },
    review_effort: {
      type: ["string", "null"], enum: [...REVIEW_EFFORT_LEVELS, null],
      description: "Review depth: standard checks correctness, requirements and writing; thorough uses Quality Control criteria, including rendered artifacts, visual quality and taste. Null uses standard. Independent of model reasoning effort."
    },
    wait: { type: ["boolean", "null"], description: "Whether to pause your turn now until the review is done (default true when null). Pass false to keep working; its findings arrive between your steps, or call wait with its lane_id to pause for them later." },
    ...modelChoiceProperties(router, freshOnly)
  });
}

const STEER_TOOL = tool(STEER_TOOL_NAME, "Send a message to one of your running lanes. By default it arrives at the lane's next step; pass urgent true to interrupt an in-flight wait, shell command, or model call so the lane sees it right away.", {
  lane_id: laneIdProperty,
  message: { type: "string" },
  urgent: {
    type: ["boolean", "null"],
    description: "Set true to interrupt the lane's in-flight wait, foreground shell command, or model call (or wake a lane waiting on sub-lanes) so it reads this immediately. Use sparingly because interrupting a foreground shell command kills it (persistent shell sessions stay alive when a wait is interrupted). Default false when null."
  }
});

const STOP_LANE_TOOL = tool(STOP_LANE_TOOL_NAME, "Stop one of your lanes and its sub-lanes. With discard false it submits what it has now; with discard true it is cancelled and its result dropped.", {
  lane_id: laneIdProperty,
  discard: { type: "boolean" }
});

const RESUME_TOOL = tool(RESUME_TOOL_NAME, "Continue one of your dormant lanes with its full context, including a failed lane after its error is resolved. By default you keep working while it runs; pass wait true to end your turn until it finishes.", {
  lane_id: laneIdProperty,
  message: { type: "string", description: "What the lane should do next." },
  extra_tokens: { type: ["integer", "null"], description: "Budget to add to the lane's share when budgets are on; otherwise null." },
  wait: { type: ["boolean", "null"], description: "Set true to end your turn now and resume once this lane finishes; must then be your last tool call. Null or false keeps you working; its result arrives between your steps, or call wait with its lane_id to pause for it later." }
});

const LIST_LANES_TOOL = tool(LIST_LANES_TOOL_NAME, "List every lane you started and their sub-lanes, including finished, stopped and expired ones: status, whether you can resume it, and what it submitted.", {});

const SHARE_TOOL = tool(SHARE_TOOL_NAME, "Lanes only. Share a short note with your sibling lanes, your parent's inbox, or both: a finding, decision or warning that would change how they act. Recipients see it at their next step.", {
  text: { type: "string", description: "One or two lines." },
  scope: {
    type: "string",
    enum: [...SHARE_SCOPES],
    description: "Who receives this note: \"siblings\" (sibling lanes only), \"parent\" (your parent's inbox only), or \"all\" (both siblings and your parent)."
  },
  wake_parent: {
    type: ["boolean", "null"],
    description: "When scope is \"parent\" or \"all\", set true to wake a parked parent right away (use only for blockers or decisions your parent must act on now). Default false when null."
  },
  urgent: {
    type: ["boolean", "null"],
    description: "Set true to interrupt running recipients in scope (aborting an in-flight wait, foreground shell command, or model call so they resume with this note right away, and also waking a parked parent if scope includes parent). Use sparingly because interrupting a foreground shell command kills it. Default false when null."
  }
});

const SUBMIT_TOOL = tool(SUBMIT_TOOL_NAME, "Lanes only. Finish your part and report to your parent. The parent reads the summary, not your reasoning.", {
  summary: { type: "string", description: "What you found or produced and anything the parent must know." },
  decisions: {
    type: ["array", "null"],
    description: "Your key choices, when you were asked to answer a question independently; otherwise null.",
    items: strictObject({
      choice: { type: "string" },
      reason: { type: "string" },
      would_change_if: { type: "string", description: "What would make you choose differently." }
    })
  },
  findings: {
    type: ["array", "null"],
    description: "Problems found, when you were asked to check a deliverable; otherwise null.",
    items: strictObject({
      priority: { type: "string", enum: [...REVIEW_PRIORITIES], description: "P0 critical, P1 high, P2 normal, P3 low. Choose by impact on the user." },
      location: { type: "string" },
      issue: { type: "string" }
    })
  },
  files: { type: "array", items: { type: "string" }, description: "Paths of the files you produced, in your lane directory or the shared folder." }
});

export function buildSwarmFunctionTools(
  toolSet: SwarmToolSet,
  router: PlatformModelRouter | null = null,
  options?: { freshOnly?: boolean }
): FunctionTool[] {
  if (toolSet === "check") return [SUBMIT_TOOL];
  const freshOnly = options?.freshOnly === true;
  return [
    buildSplitTool(router, freshOnly),
    buildDivergeTool(router, freshOnly),
    buildCheckTool(router, freshOnly),
    STEER_TOOL,
    STOP_LANE_TOOL,
    RESUME_TOOL,
    LIST_LANES_TOOL,
    SHARE_TOOL,
    SUBMIT_TOOL
  ];
}
