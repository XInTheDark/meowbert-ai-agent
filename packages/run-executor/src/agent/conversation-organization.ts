import { getNewMessageOrganizationEnabled, type ConversationMap, type ConversationNavigation } from "@meowbert/shared";
import type { PreparedAgentRunContext } from "./runtime.js";
import type { TaskExecutionJob } from "@meowbert/shared";

export interface ConversationOrganizationState {
  navigation: ConversationNavigation;
  publicMessageIds: string[];
  outline: string | null;
  graph: ConversationMap | null;
  outlineChanged: boolean;
  mapChanged: boolean;
}

export async function prepareConversationOrganization(prepared: PreparedAgentRunContext, job: TaskExecutionJob): Promise<ConversationOrganizationState | undefined> {
  if (!getNewMessageOrganizationEnabled(prepared.snapshot.workspace_model_defaults)
    // The Master keeps the project map instead of a task map.
    || prepared.isProjectMaster === true
    || (prepared.isSubtask && !prepared.snapshot.task.is_thread) || prepared.isQualityReviewSpecialist
    || (prepared.snapshot.task.workflow_internal_role && prepared.snapshot.task.workflow_internal_role !== "leader")
    || job.mode === "memory_synthesis") return undefined;
  const leaf = prepared.snapshot.branch_leaf_message_id;
  const navigation = await prepared.control.loadConversationNavigation(leaf);
  return {
    navigation,
    publicMessageIds: navigation.messages.map((message) => message.id),
    outline: navigation.outline?.markdown ?? null,
    graph: navigation.map?.graph ?? null,
    outlineChanged: false,
    mapChanged: false
  };
}

export function conversationOrganizationPrompt(_state: ConversationOrganizationState): string {
  return [
    "Every concluding final_response needs a concise, plain-text, single-line summary of the exchange (at most 160 characters). Partial response segments are exempt.",
    "For any work that spans more than a quick one-off reply, maintain the task's living Map through update_progress: keep ongoing work in steps, synthesize evolving findings and current state in state sections, and log completed phases as compact milestones."
  ].join("\n");
}
