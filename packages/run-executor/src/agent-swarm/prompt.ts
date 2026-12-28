import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentSwarmSettings, ReviewEffort } from "@meowbert/shared";
import { buildQualityReviewPrompt } from "../quality-review-prompt.js";
import { REVIEW_PRIORITY_GUIDANCE } from "../review-priority-guidance.js";
import type { ParentShareNote, SwarmNote } from "./lane-types.js";

// prompt-texts ships in the worker image next to apps/, the same way as the personality prompts.
const PROMPT_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../prompt-texts/agent-swarm");
const cachedPrompts = new Map<string, string>();

function loadPrompt(name: string): string {
  let prompt = cachedPrompts.get(name);
  if (prompt === undefined) {
    prompt = fs.readFileSync(path.join(PROMPT_DIRECTORY, name), "utf-8").trim();
    cachedPrompts.set(name, prompt);
  }
  return prompt;
}

// Appended to the swarm guide on runtimes that cannot fork an upstream session (such as agy_acp).
export const SWARM_FRESH_ONLY_NOTE = "In this runtime, every `split` and `diverge` lane starts with a fresh context and does not inherit your conversation. Include everything a lane needs in its `direction` (or `question`), `spine_path`, board records, or files.";

// In the prefix of every forked swarm agent; it covers both the parent and the lane role so lanes
// inherit the leader's prefix unchanged. Static configured budgets stay here too so every run can
// pace its depth without breaking prompt caching.
export function loadSwarmGuide(): string {
  return loadPrompt("guide.md");
}

export function buildSwarmBudgetSummary(settings: Pick<AgentSwarmSettings, "budgetsEnabled" | "tokenBudget" | "timeBudgetMinutes">): string | null {
  if (!settings.budgetsEnabled) return null;
  const parts: string[] = [];
  if (settings.timeBudgetMinutes !== null) {
    parts.push(`${settings.timeBudgetMinutes} minute${settings.timeBudgetMinutes === 1 ? "" : "s"}`);
  }
  if (settings.tokenBudget !== null) {
    parts.push(`${settings.tokenBudget.toLocaleString("en-US")} weighted tokens`);
  }
  if (parts.length === 0) return null;
  return `Configured swarm budget: ${parts.join(", ")}. Pace your depth, fan-out, and review rounds to fit within it.`;
}

export function buildSwarmGuidePrompt(
  settings: Pick<AgentSwarmSettings, "budgetsEnabled" | "tokenBudget" | "timeBudgetMinutes">,
  options?: { freshOnly?: boolean }
): string {
  const budgetSummary = buildSwarmBudgetSummary(settings);
  return [
    loadSwarmGuide(),
    budgetSummary,
    options?.freshOnly ? SWARM_FRESH_ONLY_NOTE : null
  ].filter((part): part is string => part !== null).join("\n\n");
}

// Check lanes are fresh reviewers, not forks, so they get their own prompt instead of the guide.
export function loadCheckPrompt(effort: ReviewEffort = "standard"): string {
  if (effort === "thorough") {
    return [loadPrompt("check-thorough.md"), buildQualityReviewPrompt(null, false)].join("\n\n");
  }
  return [loadPrompt("check.md"), REVIEW_PRIORITY_GUIDANCE].join("\n\n");
}

// The lane's own result for the parent's split call; the only lane-specific text in a fork.
export function buildLaneBrief(input: {
  label: string;
  title: string;
  direction: string | null;
  laneDir: string;
  // Null inside a diverge branch, whose lanes have no shared folder.
  sharedDir: string | null;
  spinePath: string | null;
  siblingTitles: string[];
  // Keys of the swarm records the lane owns from the start.
  boardKeys: string[];
  fresh?: boolean;
}): string {
  return [
    `You are lane ${input.label}: ${input.title}.`,
    input.fresh ? "You started with a fresh context and do not see your parent's conversation; work from this brief, the spine, and the files named here." : null,
    input.direction ? `Direction: ${input.direction}` : null,
    input.boardKeys.length > 0
      ? `You own these swarm records: ${input.boardKeys.map((key) => `\`${key}\``).join(", ")}. Keep their values current and retire each one when it is finished.`
      : null,
    input.spinePath ? `Spine: ${input.spinePath}. Read it before you start; it is in your parent's directory.` : null,
    input.siblingTitles.length > 0 ? `Your siblings: ${input.siblingTitles.join("; ")}.` : null,
    input.sharedDir
      ? `Your own folder is ${input.laneDir}. Code and data other lanes also use belong in the swarm's shared folder, ${input.sharedDir}. Write nowhere else.`
      : `Your own folder is ${input.laneDir}. Write nowhere else.`,
    "Work only on your part, share what would change how a sibling acts, and finish with submit."
  ].filter((line): line is string => line !== null).join("\n");
}

// The diverge counterpart of buildLaneBrief: the same question for every lane, worked alone.
export function buildDivergeBrief(input: {
  label: string;
  question: string;
  direction: string | null;
  laneDir: string;
  fresh?: boolean;
}): string {
  return [
    `You are lane ${input.label}, one of several lanes answering the same question independently.`,
    input.fresh ? "You started with a fresh context and do not see your parent's conversation; work from this question and the files named here." : null,
    `Question: ${input.question}`,
    input.direction ? `Your angle: ${input.direction}` : "Answer it your own way; you have no angle.",
    `Write files only in ${input.laneDir}.`,
    "You will not see the other answers. Work it out fully, then submit your answer with decisions: each key choice, why you made it, and what would make you choose differently."
  ].filter((line): line is string => line !== null).join("\n");
}

// The first message of a Check lane. It sees what the user asked and what would be delivered,
// never the author's reasoning.
export function buildCheckBrief(input: {
  userMessages: string[];
  draft: string;
  files: string[];
  spinePath: string | null;
  focus: string | null;
  laneDir: string;
}): string {
  return [
    "Check this deliverable for the user before it is sent.",
    "## What the user wrote",
    input.userMessages.length > 0 ? input.userMessages.map((text, index) => `${index + 1}. ${text}`).join("\n\n") : "(no messages)",
    "## Draft reply",
    input.draft,
    input.files.length > 0 ? `## Files\n${input.files.map((file) => `- ${file}`).join("\n")}` : null,
    input.spinePath ? `## Spine\nThe deliverable was written in parts from the spine at ${input.spinePath}. Look for seams first.` : null,
    input.focus ? `## Focus\n${input.focus}` : null,
    `Write any files only in ${input.laneDir}. Finish with submit and your findings.`
  ].filter((line): line is string => line !== null).join("\n\n");
}

export function buildSplitStartedMessage(lanes: Array<{ label: string; title: string }>, wait = true): string {
  return [
    `Started ${lanes.length} lane${lanes.length === 1 ? "" : "s"}: ${lanes.map((lane) => `${lane.label} (${lane.title})`).join(", ")}.`,
    wait
      ? "Your turn ends now; you resume with their results once every lane has submitted."
      : "They are running while you keep working. Finished lane results arrive between your steps, or call wait with lanes set to their lane_ids to pause until they finish."
  ].join(" ");
}

export function buildNotesBlock(notes: SwarmNote[]): string {
  return [
    "[Swarm notes]",
    ...notes.map((note) => `- ${note.kind === "auto" ? "(auto) " : ""}${note.author_title}: ${note.content}`)
  ].join("\n");
}

export function buildParentShareNotesBlock(notes: ParentShareNote[], hasActiveLanes: boolean): string {
  const woke = notes.some((note) => note.notify_parent === "wake");
  const header = woke && hasActiveLanes
    ? "[Swarm notes from your lanes — a lane woke you while lanes are still running. Steer, stop, split, or reply if needed, or call wait with lanes (an empty list for all) to keep waiting.]"
    : "[Swarm notes from your lanes]";
  return [
    header,
    ...notes.map((note) => `- ${note.author_title} (lane_id ${note.author_task_id})${note.notify_parent === "wake" ? " [urgent]" : ""}: ${note.content}`)
  ].join("\n");
}

export function buildCheckStartedMessage(wait: boolean): string {
  return wait
    ? "A fresh reviewer is checking this before it is delivered. Your turn ends now; you resume with its findings. Fix what matters, then reply again."
    : "A fresh reviewer is checking this while you keep working. Its findings arrive between your steps, or call wait with its lane_id to pause for them.";
}

export function buildResumeStartedMessage(title: string, wait: boolean): string {
  return wait
    ? `Resumed lane ${title}. Your turn ends now; you resume with its new result.`
    : `Resumed lane ${title}. It runs while you keep working; its result arrives between your steps, or call wait with its lane_id to pause for it.`;
}

export function buildLaneInboxMessage(kind: "steer" | "resume", body: string): string {
  return kind === "resume" ? `[Your parent resumed you]\n${body}` : `[Message from your parent]\n${body}`;
}

export const LANE_STOP_REASON = "Your parent stopped this lane";

export function buildForcedSubmitNote(reason: string): string {
  return `[System: ${reason}. Call submit now with your summary and files.]`;
}

export function buildLaneWrapUpNote(percent: number): string {
  return `[System: This lane has used ${percent}% of its budget share. Wrap up: finish what matters most, then submit.]`;
}

export const LEADER_BUDGET_SPENT_NOTE = "[System: The swarm's token budget is used up. Start no more lanes; deliver now with what you have.]";
export const LEADER_DEADLINE_NOTE = "[System: The swarm's time budget is up. Your lanes are submitting what they have; deliver with what you have.]";

export const RECON_NUDGE_NOTE = "[System: You have worked alone for a while this turn. If the rest has independent parts, split now; otherwise carry on.]";

export const LANE_STEP_LIMIT_NOTE = "[System: This lane has reached its step limit. Call submit now with your summary and files.]";
export const LANE_PLAIN_TEXT_NOTE = "[System: Lanes finish only with submit. Keep working with tools, then call submit with your summary and files.]";
