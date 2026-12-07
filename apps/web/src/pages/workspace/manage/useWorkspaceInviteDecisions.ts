import { useCallback, useState } from "react";
import type { ApiClient } from "../../../lib/api";
import type { WorkspaceInviteSummary } from "../../../lib/types";
import type { WorkspaceInviteAcceptResponse } from "./workspaceManageTypes";

type Flash = { tone: "success" | "error"; text: string } | null;

/** Accepting an invite (then opening its workspace) or declining it. */
export function useWorkspaceInviteDecisions(input: {
  api: ApiClient;
  setFlash: (flash: Flash) => void;
  loadWorkspaceData: () => Promise<void>;
  onWorkspaceListChanged?: () => Promise<void>;
  openWorkspace: (workspaceId: string) => void;
}) {
  const { api, loadWorkspaceData, onWorkspaceListChanged, openWorkspace, setFlash } = input;
  const [inviteDecisionId, setInviteDecisionId] = useState<string | null>(null);

  const acceptInvite = useCallback(async (invite: WorkspaceInviteSummary): Promise<void> => {
    setInviteDecisionId(invite.id);
    try {
      const response = await api.post<WorkspaceInviteAcceptResponse>(`/api/workspace-invites/${invite.id}/accept`);
      setFlash({
        tone: "success",
        text: response.createdMembership
          ? `Joined ${response.workspaceName}.`
          : `${response.workspaceName} is already available.`
      });
      await loadWorkspaceData();
      await onWorkspaceListChanged?.();
      openWorkspace(response.workspaceId);
    } catch (err) {
      setFlash({ tone: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setInviteDecisionId(null);
    }
  }, [api, loadWorkspaceData, onWorkspaceListChanged, openWorkspace, setFlash]);

  const rejectInvite = useCallback(async (invite: WorkspaceInviteSummary): Promise<void> => {
    setInviteDecisionId(invite.id);
    try {
      const response = await api.post<{ workspaceName: string }>(`/api/workspace-invites/${invite.id}/reject`);
      setFlash({ tone: "success", text: `Declined invite to ${response.workspaceName}.` });
      await loadWorkspaceData();
    } catch (err) {
      setFlash({ tone: "error", text: err instanceof Error ? err.message : String(err) });
    } finally {
      setInviteDecisionId(null);
    }
  }, [api, loadWorkspaceData, setFlash]);

  return { inviteDecisionId, acceptInvite, rejectInvite };
}
