import { normalizeTaskProgress, type TaskProgress, type TaskProgressStep } from "@meowbert/shared/task-progress";
import type { ConversationTurn } from "@meowbert/shared/conversation-organization";
import type { LiveToolCall, TaskMessage } from "../lib/types";
import { getLiveToolCallStepSummaries } from "./activityStepSummaries";
import { getResponseToolMessages } from "./responseToolMessages";

export interface TaskMapNodeView {
  step: TaskProgressStep;
  turnNumber: number | null;
  jumpMessageId: string | null;
  scopedCalls: TaskMessage[];
  liveToolText: string | null;
  children: TaskMapNodeView[];
}

export interface TaskMapState {
  progress: TaskProgress | null;
  roots: TaskMapNodeView[];
  flatNodes: TaskMapNodeView[];
  leafNodes: TaskMapNodeView[];
  activeNodeId: string | null;
  doneWorkCount: number;
  totalWorkCount: number;
}

function isProgressToolMessage(message: TaskMessage): boolean {
  return message.content_json?.tool === "update_progress" || Boolean(message.content_json?.progress);
}

function extractToolMessages(messages: TaskMessage[]): Array<{ message: TaskMessage; turnNumber: number; turnAnchorId: string }> {
  const result: Array<{ message: TaskMessage; turnNumber: number; turnAnchorId: string }> = [];
  let turnNumber = 0;
  let turnAnchorId = "";

  for (const message of messages) {
    if (message.role === "user") {
      turnNumber += 1;
      turnAnchorId = message.id;
      continue;
    }
    if (turnNumber === 0) {
      turnNumber = 1;
      turnAnchorId = message.id;
    }
    if (message.role === "tool") {
      result.push({ message, turnNumber, turnAnchorId });
      continue;
    }
    for (const responseTool of getResponseToolMessages(message)) {
      result.push({ message: responseTool, turnNumber, turnAnchorId });
    }
  }
  return result;
}

function buildTurnLookup(turns: ConversationTurn[]): Map<string, { index: number; jumpId: string }> {
  const lookup = new Map<string, { index: number; jumpId: string }>();
  for (const turn of turns) {
    const jumpId = turn.user_message_id ?? turn.id;
    lookup.set(turn.id, { index: turn.index, jumpId });
    for (const messageId of turn.message_ids) {
      lookup.set(messageId, { index: turn.index, jumpId });
    }
  }
  return lookup;
}

function pickActiveStepId(progress: TaskProgress | null): string | null {
  if (!progress || progress.steps.length === 0) return null;
  const active = [...progress.steps].reverse().find((step) => step.status === "active");
  if (active) return active.id;
  const latest = [...progress.steps].reverse().find((step) => step.status === "done" || step.status === "note");
  return latest?.id ?? progress.steps[0].id;
}

/**
 * Derives one live Task Map state from streamed messages + persisted progress, including
 * per-node scoped tool calls and turn jump anchors (no extra DB queries required).
 */
export function buildTaskMapState(input: {
  messages: TaskMessage[];
  persistedProgress?: TaskProgress | null;
  turns?: ConversationTurn[];
  liveToolCalls?: LiveToolCall[];
  isRunning?: boolean;
}): TaskMapState {
  const turnLookup = buildTurnLookup(input.turns ?? []);
  const toolEntries = extractToolMessages(input.messages);
  const callsByStepId = new Map<string, TaskMessage[]>();
  const turnByStepId = new Map<string, { index: number; jumpId: string }>();
  let streamedProgress: TaskProgress | null = null;
  let currentStepId: string | null = null;

  for (const entry of toolEntries) {
    const nextProgress = normalizeTaskProgress(entry.message.content_json?.progress);
    if (nextProgress) {
      const prevById = new Map((streamedProgress?.steps ?? []).map((step) => [step.id, step]));
      for (const step of nextProgress.steps) {
        const previous = prevById.get(step.id);
        const changed = !previous || previous.status !== step.status || previous.note !== step.note;
        if (changed || !turnByStepId.has(step.id)) {
          turnByStepId.set(step.id, { index: entry.turnNumber, jumpId: entry.turnAnchorId });
        }
      }
      streamedProgress = nextProgress;
      currentStepId = pickActiveStepId(nextProgress);
      continue;
    }
    if (!isProgressToolMessage(entry.message) && currentStepId) {
      const bucket = callsByStepId.get(currentStepId);
      if (bucket) bucket.push(entry.message);
      else callsByStepId.set(currentStepId, [entry.message]);
    }
  }

  const progress = streamedProgress ?? normalizeTaskProgress(input.persistedProgress) ?? null;
  if (!progress) {
    return { progress: null, roots: [], flatNodes: [], leafNodes: [], activeNodeId: null, doneWorkCount: 0, totalWorkCount: 0 };
  }

  const activeNodeId = pickActiveStepId(progress);
  const liveSummaries = input.isRunning ? getLiveToolCallStepSummaries(input.liveToolCalls ?? []) : [];
  const liveToolText = liveSummaries[liveSummaries.length - 1] ?? null;

  const nodeById = new Map<string, TaskMapNodeView>();
  const flatNodes: TaskMapNodeView[] = progress.steps.map((step) => {
    const fromAnchor = step.turnMessageId ? turnLookup.get(step.turnMessageId) : undefined;
    const fromStream = turnByStepId.get(step.id);
    const turnInfo = fromAnchor ?? fromStream;
    const view: TaskMapNodeView = {
      step,
      turnNumber: turnInfo?.index ?? null,
      jumpMessageId: turnInfo?.jumpId ?? step.turnMessageId ?? null,
      scopedCalls: callsByStepId.get(step.id) ?? [],
      liveToolText: input.isRunning && step.status === "active" && step.id === activeNodeId ? liveToolText : null,
      children: []
    };
    nodeById.set(step.id, view);
    return view;
  });

  const roots: TaskMapNodeView[] = [];
  for (const node of flatNodes) {
    const parent = node.step.parentId ? nodeById.get(node.step.parentId) : undefined;
    if (parent && parent !== node) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const leafNodes: TaskMapNodeView[] = [];
  for (const root of roots) {
    if (root.children.length > 0) leafNodes.push(...root.children);
    else leafNodes.push(root);
  }

  const workNodes = leafNodes.filter((node) => node.step.status !== "note");
  const doneWorkCount = workNodes.filter((node) => node.step.status === "done").length;

  return {
    progress,
    roots,
    flatNodes,
    leafNodes,
    activeNodeId,
    doneWorkCount,
    totalWorkCount: workNodes.length
  };
}
