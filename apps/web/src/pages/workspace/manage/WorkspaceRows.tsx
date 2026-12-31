import { useState } from "react";
import { workspaceFileFeatures } from "@meowbert/shared/workspace-file-features";
import { normalizeWorkspaceFileHost } from "@meowbert/shared/workspace-file-host";
import { normalizeWorkspaceType, type WorkspaceType } from "@meowbert/shared/workspace-type";
import type { WorkspaceIconKey } from "@meowbert/shared/workspace-icons";
import { Check, Laptop, Terminal, X } from "lucide-react";
import { DeviceWorkspaceRelinkButton } from "../../../components/workspace/DeviceWorkspaceRelinkButton";
import { WorkspaceIcon, WORKSPACE_ICON_OPTIONS } from "../../../components/workspaceIcon/WorkspaceIcon";
import { formatRelative } from "../../../lib/utils";
import { DropdownDivider, DropdownItem } from "../../environment/overview/ProjectOverviewDropdown";
import { TaskActionsMenu } from "../../environment/overview/TaskActionsMenu";
import { formatActor } from "./workspaceManageFormat";
import type { WorkspaceListItem, WorkspaceManageState } from "./workspaceManageTypes";
import { WorkspaceMembersPanel } from "./WorkspaceMembersPanel";

interface WorkspaceRowsProps {
  activeWorkspaceId: string;
  workspaces: WorkspaceListItem[];
  state: Pick<
    WorkspaceManageState,
    | "editingId"
    | "editIconKey"
    | "editName"
    | "editWorkspaceType"
    | "expandedWorkspaceIds"
    | "leavingWorkspaceId"
    | "workspaceMembersById"
    | "workspaceMembersErrorById"
    | "workspaceMembersLoadingById"
  >;
  onOpen: (workspaceId: string) => void;
  onEditNameChange: (value: string) => void;
  onEditIconChange: (value: WorkspaceIconKey) => void;
  onEditWorkspaceTypeChange: (value: WorkspaceType) => void;
  onSetEditingWorkspace: (workspace: WorkspaceListItem | null) => void;
  onUpdate: (workspaceId: string) => void;
  onDelete: (workspaceId: string, name: string) => void;
  onLeave: (workspace: WorkspaceListItem) => void;
  onToggleMembers: (workspaceId: string) => void;
  onRefreshMembers: (workspaceId: string) => void;
}

function WorkspaceCardEditForm(props: {
  workspaceId: string;
  editName: string;
  editIconKey: WorkspaceIconKey;
  editWorkspaceType: WorkspaceType;
  onEditNameChange: (value: string) => void;
  onEditIconChange: (value: WorkspaceIconKey) => void;
  onEditWorkspaceTypeChange: (value: WorkspaceType) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="workspace-card-edit">
      <input
        autoFocus
        aria-label="Workspace name"
        value={props.editName}
        onChange={(event) => props.onEditNameChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onSave();
          if (event.key === "Escape") props.onCancel();
        }}
      />
      <div className="workspace-card-edit-row">
        <div className="segmented-control compact" role="radiogroup" aria-label="Workspace type">
          <button
            type="button"
            role="radio"
            aria-checked={props.editWorkspaceType === "standard"}
            className={props.editWorkspaceType === "standard" ? "active" : ""}
            onClick={() => props.onEditWorkspaceTypeChange("standard")}
          >
            Standard
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={props.editWorkspaceType === "code"}
            className={props.editWorkspaceType === "code" ? "active" : ""}
            onClick={() => props.onEditWorkspaceTypeChange("code")}
          >
            <Terminal size={13} /> Code
          </button>
        </div>
        <div className="workspace-card-edit-actions">
          <button className="btn primary compact" type="button" onClick={props.onSave}>
            <Check size={14} /> Save
          </button>
          <button className="btn ghost compact" type="button" onClick={props.onCancel}>
            <X size={14} /> Cancel
          </button>
        </div>
      </div>
      <div className="workspace-icon-picker" role="radiogroup" aria-label="Workspace icon">
        {WORKSPACE_ICON_OPTIONS.map((option) => (
          <button
            key={option.key}
            type="button"
            className={props.editIconKey === option.key ? "selected" : ""}
            onClick={() => props.onEditIconChange(option.key)}
            role="radio"
            aria-checked={props.editIconKey === option.key}
            title={option.label}
          >
            <WorkspaceIcon iconKey={option.key} size={15} />
          </button>
        ))}
      </div>
    </div>
  );
}

export function WorkspaceRows(props: WorkspaceRowsProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  if (props.workspaces.length === 0) {
    return (
      <article className="workbench-empty">
        <h4>No matching workspaces</h4>
        <p>Try a different search or create a new workspace.</p>
      </article>
    );
  }

  return (
    <div className="workspace-card-grid">
      {props.workspaces.map((workspace) => {
        const isCurrent = workspace.id === props.activeWorkspaceId;
        const isEditing = props.state.editingId === workspace.id;
        const isExpanded = props.state.expandedWorkspaceIds[workspace.id] === true;
        const fileHost = normalizeWorkspaceFileHost(workspace.fileHost);
        const features = workspaceFileFeatures(fileHost);
        const workspaceType = normalizeWorkspaceType(workspace.workspaceType);
        const isCode = workspaceType === "code";
        const isDevice = fileHost.kind === "device";
        const runMenuAction = (action: () => void) => {
          setOpenMenuId(null);
          action();
        };

        return (
          <article key={workspace.id} className={`workbench-panel workspace-card${isCurrent ? " current" : ""}`}>
            {isEditing ? (
              <WorkspaceCardEditForm
                workspaceId={workspace.id}
                editName={props.state.editName}
                editIconKey={props.state.editIconKey}
                editWorkspaceType={props.state.editWorkspaceType}
                onEditNameChange={props.onEditNameChange}
                onEditIconChange={props.onEditIconChange}
                onEditWorkspaceTypeChange={props.onEditWorkspaceTypeChange}
                onSave={() => props.onUpdate(workspace.id)}
                onCancel={() => props.onSetEditingWorkspace(null)}
              />
            ) : (
              <div className="workspace-card-head">
                <span className={`workspace-card-icon${isCode ? " code" : ""}`} aria-hidden="true">
                  {isCode ? <Terminal size={17} /> : <WorkspaceIcon iconKey={workspace.iconKey} size={17} />}
                </span>
                <div className="workspace-card-body">
                  <div className="workspace-card-title-row">
                    <button
                      type="button"
                      className="workspace-card-title"
                      onClick={() => props.onOpen(workspace.id)}
                    >
                      {workspace.name}
                    </button>
                    {isCurrent ? <span className="workspace-pill current">Current</span> : null}
                    {isCode ? <span className="workspace-pill code"><Terminal size={11} /> Code</span> : null}
                    {isDevice ? <span className="workspace-pill device"><Laptop size={11} /> Device</span> : null}
                  </div>
                  <div className="workspace-card-meta">
                    <span>{workspace.projectCount} project{workspace.projectCount === 1 ? "" : "s"}</span>
                    <span>·</span>
                    <span>{workspace.memberCount} member{workspace.memberCount === 1 ? "" : "s"}</span>
                    <span>·</span>
                    <span>{workspace.role === "owner" ? "Owner" : `Owner ${formatActor(workspace.owner)}`}</span>
                    <span>·</span>
                    <span>Updated {formatRelative(workspace.updatedAt)}</span>
                  </div>
                </div>
                <div className="workspace-card-actions">
                  {!features.members ? <DeviceWorkspaceRelinkButton workspaceId={workspace.id} /> : null}
                  <TaskActionsMenu
                    open={openMenuId === workspace.id}
                    title={`Actions for ${workspace.name}`}
                    disabled={props.state.leavingWorkspaceId === workspace.id}
                    onToggle={() => setOpenMenuId((current) => current === workspace.id ? null : workspace.id)}
                  >
                    <DropdownItem onClick={() => runMenuAction(() => props.onOpen(workspace.id))}>Open</DropdownItem>
                    {features.members ? (
                      <DropdownItem onClick={() => runMenuAction(() => props.onToggleMembers(workspace.id))}>
                        {isExpanded ? "Hide members" : "Members"}
                      </DropdownItem>
                    ) : null}
                    {workspace.role === "owner" ? (
                      <DropdownItem onClick={() => runMenuAction(() => props.onSetEditingWorkspace(workspace))}>
                        Edit workspace
                      </DropdownItem>
                    ) : null}
                    <DropdownDivider />
                    {workspace.role === "owner" ? (
                      <DropdownItem danger onClick={() => runMenuAction(() => props.onDelete(workspace.id, workspace.name))}>
                        Delete
                      </DropdownItem>
                    ) : (
                      <DropdownItem danger onClick={() => runMenuAction(() => props.onLeave(workspace))}>
                        {props.state.leavingWorkspaceId === workspace.id ? "Leaving…" : "Leave"}
                      </DropdownItem>
                    )}
                  </TaskActionsMenu>
                </div>
              </div>
            )}

            {isExpanded ? (
              <WorkspaceMembersPanel
                members={props.state.workspaceMembersById[workspace.id] ?? []}
                error={props.state.workspaceMembersErrorById[workspace.id] ?? null}
                loading={props.state.workspaceMembersLoadingById[workspace.id] === true}
                onRefresh={() => props.onRefreshMembers(workspace.id)}
              />
            ) : null}
          </article>
        );
      })}
    </div>
  );
}
