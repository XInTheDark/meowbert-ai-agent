import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Cloud, FolderKanban, Laptop, Loader2, Terminal, X } from "lucide-react";
import type { WorkspaceType } from "@meowbert/shared/workspace-type";

interface CreateWorkspaceDialogProps {
  open: boolean;
  isCreating: boolean;
  canCreateOnDevice: boolean;
  onClose: () => void;
  onCreate: (input: { name: string; workspaceType: WorkspaceType; onDevice: boolean }) => Promise<boolean>;
}

export function CreateWorkspaceDialog(props: CreateWorkspaceDialogProps) {
  const { open, isCreating, canCreateOnDevice, onClose, onCreate } = props;
  const [name, setName] = useState("");
  const [workspaceType, setWorkspaceType] = useState<WorkspaceType>("standard");
  const [onDevice, setOnDevice] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isCreating) onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isCreating, onClose, open]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || isCreating) return;
    const created = await onCreate({ name: trimmed, workspaceType, onDevice });
    if (created) {
      setName("");
      setWorkspaceType("standard");
      setOnDevice(false);
      onClose();
    }
  }

  return createPortal(
    <div className="legal-overlay" onClick={isCreating ? undefined : onClose}>
      <form
        className="legal-modal workspace-create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-create-dialog-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void handleSubmit(event)}
      >
        <div className="legal-modal-header">
          <h2 id="workspace-create-dialog-title">New workspace</h2>
          <button className="action-btn" type="button" onClick={onClose} title="Close" disabled={isCreating}>
            <X size={14} />
          </button>
        </div>

        <div className="legal-modal-body workspace-create-dialog-body">
          <label className="workspace-create-field">
            <span>Name</span>
            <input
              id="workspace-create-input"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Engineering or Personal Code"
              maxLength={80}
              disabled={isCreating}
              autoFocus
            />
          </label>

          <fieldset className="workspace-create-fieldset">
            <legend>Workspace type</legend>
            <div className="workspace-type-grid" role="radiogroup" aria-label="Workspace type">
              <button
                type="button"
                role="radio"
                aria-checked={workspaceType === "standard"}
                className={`workspace-choice-card${workspaceType === "standard" ? " selected" : ""}`}
                disabled={isCreating}
                onClick={() => setWorkspaceType("standard")}
              >
                <span className="workspace-choice-icon" aria-hidden="true"><FolderKanban size={18} /></span>
                <span className="workspace-choice-copy">
                  <strong>Standard</strong>
                  <small>Projects, files, canvases, and tasks.</small>
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={workspaceType === "code"}
                className={`workspace-choice-card${workspaceType === "code" ? " selected" : ""}`}
                disabled={isCreating}
                onClick={() => setWorkspaceType("code")}
              >
                <span className="workspace-choice-icon" aria-hidden="true"><Terminal size={18} /></span>
                <span className="workspace-choice-copy">
                  <strong>Code</strong>
                  <small>Folder-first desktop coding. Pick a directory to switch or create its project.</small>
                </span>
              </button>
            </div>
          </fieldset>

          {canCreateOnDevice ? (
            <fieldset className="workspace-create-fieldset">
              <legend>File location</legend>
              <div className="workspace-type-grid" role="radiogroup" aria-label="Workspace file location">
                <button
                  type="button"
                  role="radio"
                  aria-checked={!onDevice}
                  className={`workspace-choice-card compact${!onDevice ? " selected" : ""}`}
                  disabled={isCreating}
                  onClick={() => setOnDevice(false)}
                >
                  <span className="workspace-choice-icon" aria-hidden="true"><Cloud size={16} /></span>
                  <span className="workspace-choice-copy">
                    <strong>On server</strong>
                    <small>Synced across devices.</small>
                  </span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={onDevice}
                  className={`workspace-choice-card compact${onDevice ? " selected" : ""}`}
                  disabled={isCreating}
                  onClick={() => setOnDevice(true)}
                >
                  <span className="workspace-choice-icon" aria-hidden="true"><Laptop size={16} /></span>
                  <span className="workspace-choice-copy">
                    <strong>On this device</strong>
                    <small>Workspace files stay local.</small>
                  </span>
                </button>
              </div>
            </fieldset>
          ) : null}
        </div>

        <div className="computer-use-modal-footer workspace-create-dialog-footer">
          <button className="btn ghost" type="button" onClick={onClose} disabled={isCreating}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={isCreating || !name.trim()}>
            {isCreating ? (
              <>
                <Loader2 className="task-fork-spin" size={15} />
                Creating…
              </>
            ) : "Create workspace"}
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
}
