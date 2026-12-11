import { useState } from "react";
import type { ApiClient } from "../../../lib/api";
import { MemoryDialog } from "./MemoryDialog";

export function ClearHistoryDialog(props: { api: ApiClient; workspaceId: string; onClose: () => void; onCleared: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      await props.api.delete(`/api/workspaces/${props.workspaceId}/memory/history`);
      props.onCleared();
    } catch (clearError) {
      setError(clearError instanceof Error ? clearError.message : "Unable to clear history.");
      setBusy(false);
    }
  };

  return (
    <MemoryDialog title="Delete all memory history?" onClose={props.onClose}>
      <p>Every saved version of this workspace's memory is deleted, including text you have removed since. Current memory stays as it is. This can't be undone.</p>
      {error ? <p className="error-text" role="alert">{error}</p> : null}
      <div className="memory-actions-end">
        <button className="btn ghost" type="button" onClick={props.onClose}>Cancel</button>
        <button className="btn danger" type="button" disabled={busy} onClick={() => void clear()}>{busy ? "Deleting…" : "Delete history"}</button>
      </div>
    </MemoryDialog>
  );
}
