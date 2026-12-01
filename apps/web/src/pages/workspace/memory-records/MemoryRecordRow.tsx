import { useState } from "react";
import { Archive, Pencil, Pin, PinOff } from "lucide-react";
import { MEMORY_RECORD_TYPE_LABELS, type MemoryRecord } from "@meowbert/shared/memory-records";
import { formatDateTime } from "../../../lib/utils";

interface MemoryRecordRowProps {
  record: MemoryRecord;
  onEdit: () => void;
  onTogglePin: () => void;
  onRetire: (reason: string) => Promise<boolean>;
}

const SOURCE_LABELS: Record<MemoryRecord["source"], string> = { user: "From a user", task: "From a task", check: "From a check" };

function RecordOrigin({ record }: { record: MemoryRecord }) {
  const status = record.status === "active" ? null : record.status === "retired" ? `Retired: ${record.retiredReason ?? ""}` : "Superseded";
  return (
    <p className="hint-text memory-record-origin">
      {[SOURCE_LABELS[record.source], record.sourceDetail, `version ${record.version}`, formatDateTime(record.updatedAt), status]
        .filter(Boolean).join(", ")}
      {record.link ? <> (see <code>{record.link}</code>)</> : null}
    </p>
  );
}

function RetireForm(props: { onRetire: (reason: string) => Promise<boolean>; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const retired = await props.onRetire(reason.trim());
    setBusy(false);
    // With History shown the retired row stays on the page, so the form closes itself.
    if (retired) props.onCancel();
  };
  return (
    <form className="memory-record-retire" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <input value={reason} autoFocus required placeholder="Why it no longer holds" onChange={(event) => setReason(event.target.value)} />
      <button className="btn ghost" type="button" onClick={props.onCancel}>Cancel</button>
      <button className="btn primary" type="submit" disabled={busy || reason.trim().length === 0}>Retire</button>
    </form>
  );
}

export function MemoryRecordRow(props: MemoryRecordRowProps) {
  const { record } = props;
  const [retiring, setRetiring] = useState(false);
  const active = record.status === "active";
  return (
    <div className={`memory-record-row${active ? "" : " inactive"}`}>
      <div className="memory-record-main">
        <div className="memory-record-title">
          <span className="badge muted" title={record.taskId ?? undefined}>{record.scope === "task" && record.taskId ? `task ${record.taskId.slice(0, 8)}` : record.scope}</span>
          <code>{record.key}</code>
          <span className="memory-record-type">{MEMORY_RECORD_TYPE_LABELS[record.type]}</span>
        </div>
        <p className="memory-record-value">{record.value}</p>
        <RecordOrigin record={record} />
        {active && retiring ? <RetireForm onRetire={props.onRetire} onCancel={() => setRetiring(false)} /> : null}
      </div>
      {active ? (
        <div className="memory-record-actions">
          <button className={`action-btn${record.pinned ? " active" : ""}`} type="button" onClick={props.onTogglePin}
            aria-label={record.pinned ? "Unpin" : "Pin"} title={record.pinned ? "Pinned: shown to every run" : "Pin to show it to every run"}>
            {record.pinned ? <Pin size={15} /> : <PinOff size={15} />}
          </button>
          <button className="action-btn" type="button" onClick={props.onEdit} aria-label="Edit" title="Edit">
            <Pencil size={15} />
          </button>
          <button className="action-btn" type="button" onClick={() => setRetiring(true)} aria-label="Retire" title="Retire">
            <Archive size={15} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
