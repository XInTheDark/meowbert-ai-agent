import { useState } from "react";
import {
  isPinnedByDefault,
  MEMORY_RECORD_KEY_MAX_CHARS,
  MEMORY_RECORD_TYPE_LABELS,
  MEMORY_RECORD_TYPES,
  MEMORY_RECORD_VALUE_MAX_CHARS,
  type MemoryRecord,
  type MemoryRecordScope,
  type MemoryRecordType
} from "@meowbert/shared/memory-records";
import type { MemoryRecordFields, MemoryRecordLocation } from "./useMemoryRecords";

interface MemoryRecordEditorProps {
  // The record being edited, or null to add one.
  record: MemoryRecord | null;
  projectId: string | null;
  onSave: (location: MemoryRecordLocation, fields: MemoryRecordFields) => Promise<boolean>;
  onCancel: () => void;
}

export function MemoryRecordEditor(props: MemoryRecordEditorProps) {
  const { record } = props;
  const [scope, setScope] = useState<MemoryRecordScope>(record?.scope ?? (props.projectId ? "project" : "workspace"));
  const [key, setKey] = useState(record?.key ?? "");
  const [type, setType] = useState<MemoryRecordType>(record?.type ?? "decision");
  const [value, setValue] = useState(record?.value ?? "");
  const [link, setLink] = useState(record?.link ?? "");
  const [pinned, setPinned] = useState(record?.pinned ?? isPinnedByDefault("decision"));
  const [saving, setSaving] = useState(false);

  const changeType = (next: MemoryRecordType) => {
    setType(next);
    if (!record) setPinned(isPinnedByDefault(next));
  };

  const submit = async () => {
    setSaving(true);
    const location: MemoryRecordLocation = record
      ? { scope: record.scope, projectId: record.projectId, taskId: record.taskId, key: record.key }
      : { scope, projectId: scope === "project" ? props.projectId : null, taskId: null, key };
    // An empty link removes the record's link; null would keep it.
    const saved = await props.onSave(location, { type, value, pinned, link: link.trim() });
    setSaving(false);
    if (saved) props.onCancel();
  };

  return (
    <form className="memory-record-editor" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <div className="memory-record-editor-row">
        <label>
          <span>Scope</span>
          <select className="toolbar-select" value={scope} disabled={record !== null} onChange={(event) => setScope(event.target.value as MemoryRecordScope)}>
            <option value="workspace">Workspace</option>
            {props.projectId || record?.scope === "project" ? <option value="project">Project</option> : null}
            {record?.scope === "task" ? <option value="task">Task</option> : null}
          </select>
        </label>
        <label>
          <span>Key</span>
          <input value={key} disabled={record !== null} placeholder="release-branch" maxLength={MEMORY_RECORD_KEY_MAX_CHARS} required onChange={(event) => setKey(event.target.value)} />
        </label>
        <label>
          <span>Type</span>
          <select className="toolbar-select" value={type} onChange={(event) => changeType(event.target.value as MemoryRecordType)}>
            {MEMORY_RECORD_TYPES.map((option) => <option key={option} value={option}>{MEMORY_RECORD_TYPE_LABELS[option]}</option>)}
          </select>
        </label>
      </div>
      <label>
        <span>Value</span>
        <textarea value={value} rows={3} maxLength={MEMORY_RECORD_VALUE_MAX_CHARS} required onChange={(event) => setValue(event.target.value)} />
      </label>
      <label>
        <span>Link</span>
        <input value={link} placeholder="A Memory file or URL with the detail" onChange={(event) => setLink(event.target.value)} />
      </label>
      <div className="memory-record-editor-footer">
        <label className="memory-record-pin-toggle">
          <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
          <span>Pinned: shown to every run</span>
        </label>
        <div className="row-actions">
          <button className="btn ghost" type="button" onClick={props.onCancel}>Cancel</button>
          <button className="btn primary" type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </form>
  );
}
