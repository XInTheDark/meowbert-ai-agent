// API shapes of workspace invitations.

export interface WorkspaceInviteActor {
  id: string;
  email: string;
  displayName: string | null;
}

export interface WorkspaceInviteSummary {
  id: string;
  workspaceId: string;
  workspaceName: string;
  invitedAt: string;
  owner: WorkspaceInviteActor;
  invitedBy: WorkspaceInviteActor;
}

export interface WorkspacePendingInvite {
  id: string;
  invitedUserId: string;
  email: string;
  displayName: string | null;
  invitedAt: string;
  invitedBy: WorkspaceInviteActor;
}
