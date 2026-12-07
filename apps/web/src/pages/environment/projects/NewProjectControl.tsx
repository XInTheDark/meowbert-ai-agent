import { useState, type FormEvent } from "react";
import { Plus, X } from "lucide-react";
import type { useProjectCreation } from "./useProjectCreation";

/** "New project" opens an inline name field in place; Escape or the close button puts the button back. */
export function NewProjectControl(props: { creation: ReturnType<typeof useProjectCreation> }) {
  const { creation } = props;
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button type="button" className="btn primary" onClick={() => setOpen(true)}>
        <Plus size={15} aria-hidden="true" /> New project
      </button>
    );
  }

  function close(): void {
    setOpen(false);
    creation.setDraftName("");
    creation.setError(null);
  }

  async function handleSubmit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (await creation.submit()) setOpen(false);
  }

  return (
    <form data-onboarding-id="create-project-form" onSubmit={handleSubmit} className="env-create-inline">
      <input
        autoFocus
        placeholder="Project name"
        aria-label="New project name"
        value={creation.draftName}
        onChange={(event) => creation.setDraftName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
        disabled={creation.isCreating}
      />
      <button
        className="btn primary"
        type="submit"
        disabled={!creation.draftName.trim() || creation.isCreating}
        title={creation.isCreating ? "Creating project" : "Create project"}
      >
        {creation.isCreating ? "Creating…" : "Create"}
      </button>
      <button type="button" className="icon-btn" aria-label="Cancel" title="Cancel" onClick={close}>
        <X size={15} aria-hidden="true" />
      </button>
    </form>
  );
}
