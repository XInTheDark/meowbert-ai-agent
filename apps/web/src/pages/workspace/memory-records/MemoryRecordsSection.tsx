import { useCallback, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import type { MemoryRecord } from "@meowbert/shared/memory-records";
import type { ApiClient } from "../../../lib/api";
import { MemoryRecordEditor } from "./MemoryRecordEditor";
import { MemoryRecordRow } from "./MemoryRecordRow";
import { recordLocation, useMemoryRecords } from "./useMemoryRecords";

interface MemoryRecordsSectionProps {
  api: ApiClient;
  workspaceId: string | null;
  projectId: string | null;
  onError: (message: string) => void;
}

const SCOPE_ORDER = { task: 0, swarm: 1, project: 2, workspace: 3 } as const;

export function MemoryRecordsSection(props: MemoryRecordsSectionProps) {
  const [includeInactive, setIncludeInactive] = useState(false);
  // "new" for the add form, a record id while editing it.
  const [editing, setEditing] = useState<string | null>(null);
  const { records, loading, save, retire } = useMemoryRecords({ ...props, includeInactive });

  const shown = useMemo(() => [...records]
    .sort((left, right) => SCOPE_ORDER[left.scope] - SCOPE_ORDER[right.scope] || left.key.localeCompare(right.key) || right.version - left.version),
  [records]);

  const togglePin = useCallback((record: MemoryRecord) => {
    void save(recordLocation(record), { value: null, pinned: !record.pinned, link: null });
  }, [save]);

  return (
    <section className="stack-form" style={{ gap: "0.7rem" }}>
      <div className="section-head">
        <div>
          <h4 style={{ margin: 0 }}>Records</h4>
          <p className="hint-text" style={{ margin: "0.2rem 0 0" }}>Settled points such as decisions, instructions and constraints, and the boards of Agent Swarm tasks. Pinned records are shown to every run; tasks find the rest when they need them.</p>
        </div>
        <div className="row-actions">
          <label className="memory-record-pin-toggle">
            <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
            <span>History</span>
          </label>
          <button className="btn ghost" type="button" disabled={editing === "new"} onClick={() => setEditing("new")}>
            <Plus size={16} /> Add
          </button>
        </div>
      </div>

      {editing === "new" ? <MemoryRecordEditor record={null} projectId={props.projectId} onSave={save} onCancel={() => setEditing(null)} /> : null}

      {loading && records.length === 0 ? <p className="muted-text">Loading records…</p> : records.length === 0 ? (
        <p className="muted-text">No records yet. Tasks add them as points are settled, or add one here.</p>
      ) : (
        <div className="memory-record-list">
          {shown.map((record) => editing === record.id ? (
            <MemoryRecordEditor key={record.id} record={record} projectId={props.projectId} onSave={save} onCancel={() => setEditing(null)} />
          ) : (
            <MemoryRecordRow
              key={record.id}
              record={record}
              onEdit={() => setEditing(record.id)}
              onTogglePin={() => togglePin(record)}
              onRetire={(reason) => retire(recordLocation(record), reason)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
