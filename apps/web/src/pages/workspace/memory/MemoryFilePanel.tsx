import { useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import type { MemoryFileEntry } from "@meowbert/shared/memory-history-types";
import type { ApiClient } from "../../../lib/api";
import { MemoryMarkdown } from "./MemoryMarkdown";
import { changedByText } from "./memoryText";
import { useMemoryFile } from "./useMemoryFile";

interface MemoryFilePanelProps {
  api: ApiClient;
  workspaceId: string;
  projectId: string | null;
  path: string;
  files: MemoryFileEntry[];
  userId: string | null;
  onOpen: (path: string) => void;
  onBack: () => void;
  onSaved: () => void;
}

function Editor(props: { initial: string; saving: boolean; label: string; onSave: (content: string) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(props.initial);
  return (
    <div className="memory-editor">
      <textarea aria-label={props.label} value={draft} onChange={(event) => setDraft(event.target.value)} spellCheck={false} />
      <div className="memory-actions-end">
        <button className="btn ghost" type="button" onClick={props.onCancel}>Cancel</button>
        <button className="btn primary" type="button" disabled={props.saving || draft === props.initial} onClick={() => props.onSave(draft)}>
          {props.saving ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

export function MemoryFilePanel(props: MemoryFilePanelProps) {
  const { file, error, saving, save, reload } = useMemoryFile(props);
  // The hash the edit started from, so a change made meanwhile is never overwritten.
  const [editing, setEditing] = useState<string | null>(null);
  const entry = props.files.find((item) => item.path === props.path);
  const markdown = /\.(md|markdown)$/i.test(props.path);

  return (
    <article className="memory-panel">
      <header className="memory-panel-head">
        <button className="icon-btn memory-back" type="button" aria-label="Back to the list" onClick={props.onBack}><ArrowLeft size={16} /></button>
        <div className="memory-panel-title">
          <h3>{props.path}</h3>
          {entry ? <p className="memory-meta">{changedByText(entry, props.userId)}</p> : null}
        </div>
        {file && editing === null ? (
          <button className="btn ghost" type="button" onClick={() => setEditing(file.hash)}><Pencil size={15} /> Edit</button>
        ) : null}
      </header>
      <div className="memory-panel-body">
        {error ? (
          <p className="error-text" role="alert">
            {error} <button type="button" className="memory-link" onClick={() => { setEditing(null); void reload(); }}>Reload</button>
          </p>
        ) : null}
        {!file ? (error ? null : <p className="muted-text">Opening…</p>) : editing !== null ? (
          <Editor initial={file.content} label={props.path} saving={saving} onCancel={() => setEditing(null)}
            onSave={(content) => void save(content, editing).then((saved) => { if (saved) setEditing(null); })} />
        ) : markdown ? (
          <MemoryMarkdown content={file.content} path={props.path} paths={new Set(props.files.map((item) => item.path))} onOpen={props.onOpen} />
        ) : (
          <pre className="memory-raw">{file.content}</pre>
        )}
      </div>
    </article>
  );
}
