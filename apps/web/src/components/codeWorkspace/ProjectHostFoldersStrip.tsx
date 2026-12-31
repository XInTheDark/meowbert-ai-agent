import { useEffect, useRef, useState } from "react";
import { ArrowRightLeft, ExternalLink, Folder, Trash2 } from "lucide-react";
import type { HostFolderLink, Project } from "../../lib/types";
import { formatCompactHostPath } from "../../task/useWorkspaceCodeFolders";

interface ProjectHostFoldersStripProps {
  project: Project;
  folders: HostFolderLink[];
  otherProjects: Project[];
  disabled: boolean;
  onMoveFolder: (link: HostFolderLink, targetProjectId: string) => Promise<void>;
  onUnlinkFolder: (link: HostFolderLink) => Promise<void>;
  onRevealFolder: (link: HostFolderLink) => Promise<void>;
}

export function ProjectHostFoldersStrip(props: ProjectHostFoldersStripProps) {
  const { folders, otherProjects, disabled } = props;
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeFolderId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setActiveFolderId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActiveFolderId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [activeFolderId]);

  if (folders.length === 0) return null;

  return (
    <div className="project-card-folders" ref={rootRef}>
      {folders.map((folder) => {
        const isOpen = activeFolderId === folder.id;
        return (
          <div key={folder.id} className="project-folder-chip-wrap">
            <button
              type="button"
              className={`project-folder-chip${isOpen ? " active" : ""}`}
              title={folder.hostPath}
              disabled={disabled}
              onClick={() => setActiveFolderId((current) => current === folder.id ? null : folder.id)}
            >
              <Folder size={12} aria-hidden="true" />
              <span>{folder.name}</span>
            </button>
            {isOpen ? (
              <div className="project-folder-popover" role="dialog" aria-label={`Folder ${folder.name}`}>
                <div className="project-folder-popover-path" title={folder.hostPath}>
                  {formatCompactHostPath(folder.hostPath)}
                </div>
                <div className="project-folder-popover-actions">
                  <button
                    type="button"
                    className="btn ghost compact"
                    onClick={() => {
                      setActiveFolderId(null);
                      void props.onRevealFolder(folder);
                    }}
                  >
                    <ExternalLink size={12} /> Reveal
                  </button>
                  <button
                    type="button"
                    className="btn ghost compact danger-outline"
                    onClick={() => {
                      setActiveFolderId(null);
                      void props.onUnlinkFolder(folder);
                    }}
                  >
                    <Trash2 size={12} /> Unlink
                  </button>
                </div>
                {otherProjects.length > 0 ? (
                  <label className="project-folder-move-field">
                    <span><ArrowRightLeft size={12} /> Move to project</span>
                    <select
                      defaultValue=""
                      onChange={(event) => {
                        if (event.target.value) {
                          setActiveFolderId(null);
                          void props.onMoveFolder(folder, event.target.value);
                        }
                      }}
                    >
                      <option value="" disabled>Choose project…</option>
                      {otherProjects.map((target) => (
                        <option key={target.id} value={target.id}>{target.name}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
