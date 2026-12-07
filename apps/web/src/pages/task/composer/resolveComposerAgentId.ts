import type { AgentSummary } from "../../../components/tasks/AgentDropdown";
import type { UserProfile } from "../../../lib/types";
import { canSelectTaskModel } from "../../../task/taskModelSelection";

/** The draft's agent when still offered, else the workspace default, else the first agent offered. */
export function resolveComposerAgentId(input: {
  user: UserProfile | null;
  availableAgents: AgentSummary[];
  draftAgentId: string | null | undefined;
  defaultAgentId: string | null;
}): string | null {
  const { availableAgents, defaultAgentId, draftAgentId } = input;
  if (!canSelectTaskModel(input.user) || availableAgents.length === 0) {
    return null;
  }

  if (typeof draftAgentId === "string" && availableAgents.some((agent) => agent.id === draftAgentId)) {
    return draftAgentId;
  }

  if (typeof defaultAgentId === "string" && availableAgents.some((agent) => agent.id === defaultAgentId)) {
    return defaultAgentId;
  }

  return availableAgents[0]?.id ?? null;
}
