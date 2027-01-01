import {
  normalizeTaskProgress,
  type TaskMilestone,
  type TaskProgress,
  type TaskProgressStep,
  type TaskStateSection
} from "@meowbert/shared/task-progress";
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

export interface TaskMapStateSectionView {
  section: TaskStateSection;
  turnNumber: number | null;
  jumpMessageId: string | null;
}

export interface TaskMapMilestoneView {
  milestone: TaskMilestone;
  turnNumber: number | null;
  jumpMessageId: string | null;
}

export interface TaskMapState {
  progress: TaskProgress | null;
  roots: TaskMapNodeView[];
  flatNodes: TaskMapNodeView[];
  leafNodes: TaskMapNodeView[];
  ongoingNodes: TaskMapNodeView[];
  completedNodes: TaskMapNodeView[];
  stateSections: TaskMapStateSectionView[];
  milestones: TaskMapMilestoneView[];
  activeNodeId: string | null;
  doneWorkCount: number;
  totalWorkCount: number;
  isRunning: boolean;
  liveToolText: string | null;
}

interface TurnAnchor {
  index: number;
  jumpId: string;
}

interface StreamTrace {
  streamedProgress: TaskProgress | null;
  callsByStepId: Map<string, TaskMessage[]>;
  turnByStepId: Map<string, TurnAnchor>;
  turnByStateId: Map<string, TurnAnchor>;
  turnByMilestoneId: Map<string, TurnAnchor>;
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

function buildTurnLookup(turns: ConversationTurn[]): Map<string, TurnAnchor> {
  const lookup = new Map<string, TurnAnchor>();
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

function collectStreamTrace(messages: TaskMessage[]): StreamTrace {
  const toolEntries = extractToolMessages(messages);
  const callsByStepId = new Map<string, TaskMessage[]>();
  const turnByStepId = new Map<string, TurnAnchor>();
  const turnByStateId = new Map<string, TurnAnchor>();
  const turnByMilestoneId = new Map<string, TurnAnchor>();
  let streamedProgress: TaskProgress | null = null;
  let currentStepId: string | null = null;

  for (const entry of toolEntries) {
    const nextProgress = normalizeTaskProgress(entry.message.content_json?.progress);
    if (nextProgress) {
      const anchor: TurnAnchor = { index: entry.turnNumber, jumpId: entry.turnAnchorId };
      const prevSteps = new Map((streamedProgress?.steps ?? []).map((step) => [step.id, step]));
      for (const step of nextProgress.steps) {
        const previous = prevSteps.get(step.id);
        const changed = !previous || previous.status !== step.status || previous.note !== step.note;
        if (changed || !turnByStepId.has(step.id)) turnByStepId.set(step.id, anchor);
      }
      const prevState = new Map((streamedProgress?.state ?? []).map((section) => [section.id, section]));
      for (const section of nextProgress.state) {
        const previous = prevState.get(section.id);
        const changed = !previous || previous.body !== section.body || previous.title !== section.title;
        if (changed || !turnByStateId.has(section.id)) turnByStateId.set(section.id, anchor);
      }
      for (const milestone of nextProgress.milestones) {
        if (!turnByMilestoneId.has(milestone.id)) turnByMilestoneId.set(milestone.id, anchor);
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
  return { streamedProgress, callsByStepId, turnByStepId, turnByStateId, turnByMilestoneId };
}

function isOngoingRoot(node: TaskMapNodeView): boolean {
  if (node.step.status === "active" || node.step.status === "pending") return true;
  return node.children.some((child) => child.step.status === "active" || child.step.status === "pending");
}

function ongoingSortRank(node: TaskMapNodeView): number {
  if (node.step.status === "active" || node.children.some((child) => child.step.status === "active")) return 0;
  return 1;
}

function buildStateSections(
  progress: TaskProgress,
  legacyNoteNodes: TaskMapNodeView[],
  turnLookup: Map<string, TurnAnchor>,
  turnByStateId: Map<string, TurnAnchor>
): TaskMapStateSectionView[] {
  const sections: TaskMapStateSectionView[] = progress.state.map((section) => {
    const info = (section.turnMessageId ? turnLookup.get(section.turnMessageId) : undefined)
      ?? turnByStateId.get(section.id);
    return {
      section,
      turnNumber: info?.index ?? null,
      jumpMessageId: info?.jumpId ?? section.turnMessageId ?? null
    };
  });
  const seenIds = new Set(sections.map((item) => item.section.id));
  for (const noteNode of legacyNoteNodes) {
    if (seenIds.has(noteNode.step.id)) continue;
    sections.push({
      section: {
        id: noteNode.step.id,
        title: noteNode.step.title,
        body: noteNode.step.note ?? "",
        refs: noteNode.step.refs,
        turnMessageId: noteNode.step.turnMessageId
      },
      turnNumber: noteNode.turnNumber,
      jumpMessageId: noteNode.jumpMessageId
    });
  }
  return sections;
}

function buildMilestones(
  progress: TaskProgress,
  turnLookup: Map<string, TurnAnchor>,
  turnByMilestoneId: Map<string, TurnAnchor>
): TaskMapMilestoneView[] {
  return progress.milestones.map((milestone) => {
    const info = (milestone.turnMessageId ? turnLookup.get(milestone.turnMessageId) : undefined)
      ?? turnByMilestoneId.get(milestone.id);
    return {
      milestone,
      turnNumber: info?.index ?? null,
      jumpMessageId: info?.jumpId ?? milestone.turnMessageId ?? null
    };
  });
}

function emptyTaskMapState(isRunning: boolean, liveToolText: string | null): TaskMapState {
  return {
    progress: null,
    roots: [],
    flatNodes: [],
    leafNodes: [],
    ongoingNodes: [],
    completedNodes: [],
    stateSections: [],
    milestones: [],
    activeNodeId: null,
    doneWorkCount: 0,
    totalWorkCount: 0,
    isRunning,
    liveToolText
  };
}

/**
 * Derives one live Task Map state from streamed messages + persisted progress, including
 * ongoing work, living task state sections, chronological milestones, and scoped tool calls.
 */
export function buildTaskMapState(input: {
  messages: TaskMessage[];
  persistedProgress?: TaskProgress | null;
  turns?: ConversationTurn[];
  liveToolCalls?: LiveToolCall[];
  isRunning?: boolean;
}): TaskMapState {
  const isRunning = input.isRunning === true;
  const liveSummaries = isRunning ? getLiveToolCallStepSummaries(input.liveToolCalls ?? []) : [];
  const liveToolText = liveSummaries[liveSummaries.length - 1] ?? null;
  const turnLookup = buildTurnLookup(input.turns ?? []);
  const trace = collectStreamTrace(input.messages);

  const progress = trace.streamedProgress ?? normalizeTaskProgress(input.persistedProgress) ?? null;
  if (!progress) return emptyTaskMapState(isRunning, liveToolText);

  const activeNodeId = pickActiveStepId(progress);
  const nodeById = new Map<string, TaskMapNodeView>();
  const flatNodes: TaskMapNodeView[] = progress.steps.map((step) => {
    const turnInfo = (step.turnMessageId ? turnLookup.get(step.turnMessageId) : undefined)
      ?? trace.turnByStepId.get(step.id);
    const view: TaskMapNodeView = {
      step,
      turnNumber: turnInfo?.index ?? null,
      jumpMessageId: turnInfo?.jumpId ?? step.turnMessageId ?? null,
      scopedCalls: trace.callsByStepId.get(step.id) ?? [],
      liveToolText: isRunning && step.status === "active" && step.id === activeNodeId ? liveToolText : null,
      children: []
    };
    nodeById.set(step.id, view);
    return view;
  });

  const roots: TaskMapNodeView[] = [];
  for (const node of flatNodes) {
    const parent = node.step.parentId ? nodeById.get(node.step.parentId) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.push(node);
  }

  const workRoots = roots.filter((root) => root.step.status !== "note");
  const legacyNoteNodes = roots.filter((root) => root.step.status === "note");
  const ongoingNodes = workRoots.filter(isOngoingRoot).sort((a, b) => ongoingSortRank(a) - ongoingSortRank(b));
  const completedNodes = workRoots.filter((root) => !isOngoingRoot(root));

  const leafNodes: TaskMapNodeView[] = [];
  for (const root of workRoots) {
    if (root.children.length > 0) leafNodes.push(...root.children);
    else leafNodes.push(root);
  }
  const workLeaves = leafNodes.filter((node) => node.step.status !== "note");
  const doneWorkCount = workLeaves.filter((node) => node.step.status === "done").length;

  return {
    progress,
    roots,
    flatNodes,
    leafNodes,
    ongoingNodes,
    completedNodes,
    stateSections: buildStateSections(progress, legacyNoteNodes, turnLookup, trace.turnByStateId),
    milestones: buildMilestones(progress, turnLookup, trace.turnByMilestoneId),
    activeNodeId,
    doneWorkCount,
    totalWorkCount: workLeaves.length,
    isRunning,
    liveToolText
  };
}
