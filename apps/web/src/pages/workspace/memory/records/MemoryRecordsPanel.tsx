import { useState } from "react";
import { ArrowLeft, ChevronDown, ChevronRight, Plus } from "lucide-react";
import type { MemoryRecord } from "@meowbert/shared/memory-records";
import { matchesRecord, scopeRecords } from "../memoryNavItems";
import { countText } from "../memoryText";
import { MemoryRecordEditor } from "./MemoryRecordEditor";
import { MemoryRecordRow } from "./MemoryRecordRow";
import { recordLocation, type useMemoryRecords } from "./useMemoryRecords";

interface MemoryRecordsPanelProps {
  state: ReturnType<typeof useMemoryRecords>;
  projectId: string | null;
  filter: string;
  includeInactive: boolean;
  onIncludeInactiveChange: (value: boolean) => void;
  onBack: () => void;
}

export function MemoryRecordsPanel(props: MemoryRecordsPanelProps) {
  const { records, loading, save, retire } = props.state;
  // "new" for the add form, a record id while editing it.
  const [editing, setEditing] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  const groups = scopeRecords(records.filter((record) => matchesRecord(record, props.filter)), props.projectId);
  const empty = groups.pinned.length + groups.other.length + groups.notes.length === 0;

  const row = (record: MemoryRecord) => editing === record.id ? (
    <MemoryRecordEditor key={record.id} record={record} projectId={props.projectId} onSave={save} onCancel={() => setEditing(null)} />
  ) : (
    <MemoryRecordRow key={record.id} record={record} onEdit={() => setEditing(record.id)}
      onTogglePin={() => void save(recordLocation(record), { value: null, pinned: !record.pinned, link: null })}
      onRetire={(reason) => retire(recordLocation(record), reason)} />
  );

  return (
    <article className="memory-panel">
      <header className="memory-panel-head">
        <button className="icon-btn memory-back" type="button" aria-label="Back to the list" onClick={props.onBack}><ArrowLeft size={16} /></button>
        <div className="memory-panel-title">
          <h3>Records</h3>
          <p className="memory-meta">Short points such as decisions, deadlines and constraints</p>
        </div>
        <label className="memory-check">
          <input type="checkbox" checked={props.includeInactive} onChange={(event) => props.onIncludeInactiveChange(event.target.checked)} />
          <span>Show old versions</span>
        </label>
        <button className="btn ghost" type="button" disabled={editing === "new"} onClick={() => setEditing("new")}><Plus size={15} /> Add record</button>
      </header>
      <div className="memory-panel-body">
        {editing === "new" ? <MemoryRecordEditor record={null} projectId={props.projectId} onSave={save} onCancel={() => setEditing(null)} /> : null}
        {loading && records.length === 0 ? <p className="muted-text">Loading records…</p> : empty ? (
          <p className="muted-text">{props.filter ? "No records match." : "No records yet. Tasks add them as points are settled, or add one here."}</p>
        ) : null}
        {groups.pinned.length > 0 ? <><h4 className="memory-group-title">Loaded into every task</h4>{groups.pinned.map(row)}</> : null}
        {groups.other.length > 0 ? <><h4 className="memory-group-title">Looked up when needed</h4>{groups.other.map(row)}</> : null}
        {groups.notes.length > 0 ? (
          <>
            <button type="button" className="memory-fold" aria-expanded={showNotes} onClick={() => setShowNotes((value) => !value)}>
              {showNotes ? <ChevronDown size={15} /> : <ChevronRight size={15} />}Working notes from tasks ({countText(groups.notes.length, "record")})
            </button>
            {showNotes ? groups.notes.map(row) : null}
          </>
        ) : null}
      </div>
    </article>
  );
}
