import { Check, Mail, X } from "lucide-react";
import type { WorkspaceInviteSummary } from "../../../lib/types";
import { formatRelative } from "../../../lib/utils";
import { formatActor, formatInviteStorage } from "./workspaceManageFormat";
import type { WorkspaceManageState } from "./workspaceManageTypes";

interface InviteRowsProps {
  invites: WorkspaceInviteSummary[];
  state: Pick<WorkspaceManageState, "inviteDecisionId" | "inviteDetailsById" | "inviteDetailErrorsById" | "inviteDetailLoadingById">;
  onAccept: (invite: WorkspaceInviteSummary) => void;
  onReject: (invite: WorkspaceInviteSummary) => void;
}

export function InviteRows(props: InviteRowsProps) {
  if (props.invites.length === 0) {
    return (
      <article className="workbench-empty">
        <h4>No pending invites</h4>
        <p>Invitations to join other workspaces will appear here.</p>
      </article>
    );
  }

  return (
    <div className="workspace-card-grid">
      {props.invites.map((invite) => {
        const detail = props.state.inviteDetailsById[invite.id] ?? null;
        const error = props.state.inviteDetailErrorsById[invite.id] ?? null;
        const loading = props.state.inviteDetailLoadingById[invite.id] === true;
        const busy = props.state.inviteDecisionId === invite.id;

        return (
          <article key={invite.id} className="workbench-panel workspace-card">
            <div className="workspace-card-head">
              <span className="workspace-card-icon" aria-hidden="true"><Mail size={17} /></span>
              <div className="workspace-card-body">
                <div className="workspace-card-title-row">
                  <strong className="workspace-card-static-title">{invite.workspaceName}</strong>
                  <span className="workspace-pill">Invite</span>
                </div>
                <div className="workspace-card-meta">
                  <span>Invited by {formatActor(invite.invitedBy)}</span>
                  <span>·</span>
                  <span>{formatRelative(invite.invitedAt)}</span>
                  {detail ? (
                    <>
                      <span>·</span>
                      <span>{detail.projectCount ?? detail.environmentCount} projects</span>
                      {formatInviteStorage(detail) ? <><span>·</span><span>{formatInviteStorage(detail)}</span></> : null}
                    </>
                  ) : loading ? (
                    <><span>·</span><span>Loading details…</span></>
                  ) : null}
                </div>
                {error ? <p className="error-text">{error}</p> : null}
              </div>

              <div className="workspace-card-actions">
                <button className="btn ghost compact" type="button" disabled={busy} onClick={() => props.onReject(invite)}>
                  <X size={14} /> Decline
                </button>
                <button className="btn primary compact" type="button" disabled={busy} onClick={() => props.onAccept(invite)}>
                  <Check size={14} /> Accept
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}
