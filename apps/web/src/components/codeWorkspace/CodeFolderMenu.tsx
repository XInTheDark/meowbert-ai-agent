import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRightLeft, Check, ChevronDown, ExternalLink, Folder, FolderOpen, FolderPlus, Plus, Trash2 } from "lucide-react";
import type { HostFolderLink, Project } from "../../lib/types";
import { formatCompactHostPath } from "../../task/useWorkspaceCodeFolders";

interface CodeFolderMenuProps {
  workspaceId: string;
  activeProject: Project | undefined;
  projects: Project[];
  foldersByProjectId: Map<string, HostFolderLink[]>;
  disabled: boolean;
  onOpenFolder: () => Promise<void>;
  onAddFolder: (projectId: string) => Promise<void>;
  onMoveFolder: (link: HostFolderLink, targetProjectId: string) => Promise<void>;
  onUnlinkFolder: (link: HostFolderLink) => Promise<void>;
  onRevealFolder: (link: HostFolderLink) => Promise<void>;
}

function CurrentFolderRow(props: {
  folder: HostFolderLink;
  otherProjects: Project[];
  disabled: boolean;
  onReveal: () => void;
  onMove: (targetProjectId: string) => void;
  onUnlink: () => void;
}) {
  const [moving, setMoving] = useState(false);

  return (
    <div className="code-folder-row">
      <div className="code-folder-row-info" title={props.folder.hostPath}>
        <Folder size={13} aria-hidden="true" />
        <div className="code-folder-row-text">
          <strong>{props.folder.name}</strong>
          <span>{formatCompactHostPath(props.folder.hostPath)}</span>
        </div>
      </div>
      <div className="code-folder-row-actions">
        <button type="button" className="icon-btn" title="Reveal in Finder" onClick={props.onReveal} disabled={props.disabled}>
          <ExternalLink size={13} />
        </button>
        {props.otherProjects.length > 0 ? (
          <button
            type="button"
            className="icon-btn"
            title="Move to another project"
            onClick={() => setMoving((value) => !value)}
            disabled={props.disabled}
          >
            <ArrowRightLeft size={13} />
          </button>
        ) : null}
        <button type="button" className="icon-btn danger" title="Unlink folder" onClick={props.onUnlink} disabled={props.disabled}>
          <Trash2 size={13} />
        </button>
      </div>
      {moving ? (
        <div className="code-folder-move-row">
          <select
            aria-label={`Move ${props.folder.name} to project`}
            defaultValue=""
            disabled={props.disabled}
            onChange={(event) => {
              if (event.target.value) {
                props.onMove(event.target.value);
                setMoving(false);
              }
            }}
          >
            <option value="" disabled>Move to project…</option>
            {props.otherProjects.map((project) => (
              <option key={project.id} value={project.id}>{project.name}</option>
            ))}
          </select>
        </div>
      ) : null}
    </div>
  );
}

export function CodeFolderMenu(props: CodeFolderMenuProps) {
  const { workspaceId, activeProject, projects, foldersByProjectId, disabled } = props;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const activeFolders = activeProject ? (foldersByProjectId.get(activeProject.id) ?? []) : [];
  const activeProjects = projects.filter((project) => project.status !== "archived");
  const otherProjects = activeProjects.filter((project) => project.id !== activeProject?.id);
  const primaryLabel = activeFolders[0]?.name ?? activeProject?.name ?? "Open folder";
  const extraCount = activeFolders.length > 1 ? activeFolders.length - 1 : 0;

  return (
    <div className="code-folder-menu" ref={rootRef}>
      <button
        type="button"
        className="btn ghost code-folder-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        title={activeFolders.length > 0 ? activeFolders.map((folder) => folder.hostPath).join("\n") : "Select or manage code directories"}
        onClick={() => setOpen((value) => !value)}
      >
        <FolderOpen size={14} aria-hidden="true" />
        <span className="code-folder-trigger-label">{primaryLabel}</span>
        {extraCount > 0 ? <span className="code-folder-trigger-count">+{extraCount}</span> : null}
        <ChevronDown size={13} aria-hidden="true" />
      </button>

      {open ? (
        <div className="code-folder-popover" role="dialog" aria-label="Code directories">
          {activeProject ? (
            <div className="code-folder-section">
              <div className="code-folder-section-head">
                <span>{activeProject.name}</span>
                <button
                  type="button"
                  className="btn ghost compact"
                  disabled={disabled}
                  onClick={() => void props.onAddFolder(activeProject.id)}
                >
                  <Plus size={12} /> Add folder
                </button>
              </div>
              {activeFolders.length > 0 ? (
                <div className="code-folder-list">
                  {activeFolders.map((folder) => (
                    <CurrentFolderRow
                      key={folder.id}
                      folder={folder}
                      otherProjects={otherProjects}
                      disabled={disabled}
                      onReveal={() => void props.onRevealFolder(folder)}
                      onMove={(targetId) => void props.onMoveFolder(folder, targetId)}
                      onUnlink={() => void props.onUnlinkFolder(folder)}
                    />
                  ))}
                </div>
              ) : (
                <p className="code-folder-empty">No directories linked to this project yet.</p>
              )}
            </div>
          ) : null}

          {otherProjects.length > 0 ? (
            <div className="code-folder-section">
              <div className="code-folder-section-head">
                <span>Switch project</span>
              </div>
              <div className="code-folder-switch-list">
                {otherProjects.map((project) => {
                  const linked = foldersByProjectId.get(project.id) ?? [];
                  return (
                    <button
                      key={project.id}
                      type="button"
                      className="code-folder-switch-item"
                      onClick={() => {
                        setOpen(false);
                        navigate(`/app/${workspaceId}/projects/${project.id}/tasks/new`);
                      }}
                    >
                      <Folder size={13} aria-hidden="true" />
                      <span className="code-folder-switch-copy">
                        <strong>{project.name}</strong>
                        {linked.length > 0 ? (
                          <small>{linked.map((item) => item.name).join(", ")}</small>
                        ) : null}
                      </span>
                      {project.id === activeProject?.id ? <Check size={13} /> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="code-folder-footer">
            <button
              type="button"
              className="btn primary compact code-folder-open-btn"
              disabled={disabled}
              onClick={() => {
                setOpen(false);
                void props.onOpenFolder();
              }}
            >
              <FolderPlus size={14} aria-hidden="true" /> Open folder…
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
