import type { WorkspacePackvcsCopySource } from "@meowbert/shared";
import { FormEvent, useState } from "react";

export function PackvcsCopyForm(props: {
  sources: WorkspacePackvcsCopySource[];
  disabled: boolean;
  copying: boolean;
  error: string | null;
  onCopy: (source: WorkspacePackvcsCopySource) => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const selected = props.sources.find((source) => source.workspaceId === selectedId) ?? null;

  function submit(event: FormEvent): void {
    event.preventDefault();
    if (selected) props.onCopy(selected);
  }

  return (
    <form className="packvcs-copy-form" onSubmit={submit}>
      <label>
        <strong>Copy from another workspace</strong>
        <select value={selected ? selectedId : ""} onChange={(event) => setSelectedId(event.target.value)} disabled={props.disabled}>
          <option value="">Choose a workspace</option>
          {props.sources.map((source) => (
            <option key={source.workspaceId} value={source.workspaceId}>{source.name}</option>
          ))}
        </select>
      </label>
      <button className="btn ghost" type="submit" disabled={props.disabled || !selected}>
        {props.copying ? "Copying..." : "Copy"}
      </button>
      {props.error ? <p className="error-text">{props.error}</p> : null}
    </form>
  );
}
