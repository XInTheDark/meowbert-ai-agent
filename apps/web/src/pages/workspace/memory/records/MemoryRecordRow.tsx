import { useState } from "react";
import { Archive, Pencil, Pin, PinOff } from "lucide-react";
import type { MemoryRecord } from "@meowbert/shared/memory-records";
import { formatWhen } from "../memoryText";

interface MemoryRecordRowProps {
  record: MemoryRecord;
  onEdit: () => void;
  onTogglePin: () => void;
  onRetire: (reason: string) => Promise<boolean>;
}

function recordOrigin(record: MemoryRecord): string {
  const from = record.source === "user" ? "Set on this page" : `From ${record.source}`;
  const owner = record.taskId ? `, task ${record.taskId.slice(0, 8)}` : "";
  const status = record.status === "active" ? "" : record.status === "retired" ? `. Retired: ${record.retiredReason ?? ""}` : ". Replaced by a newer version";
  return `${from}, ${formatWhen(record.updatedAt)}${owner}${status}`;
}

function RetireForm(props: { onRetire: (reason: string) => Promise<boolean>; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    const retired = await props.onRetire(reason.trim());
    setBusy(false);
    // With old versions shown the retired row stays, so the form closes itself.
    if (retired) props.onCancel();
  };
  return (
    <form className="memory-record-retire" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <input value={reason} autoFocus required aria-label="Why it no longer holds" placeholder="Why it no longer holds" onChange={(event) => setReason(event.target.value)} />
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
    <div className={`memory-record${active ? "" : " inactive"}`}>
      <code>{record.key}</code>
      <div>
        <p className="memory-record-value">{record.value}</p>
        <p className="memory-meta">{recordOrigin(record)}{record.link ? <> (see <code>{record.link}</code>)</> : null}</p>
        {active && retiring ? <RetireForm onRetire={props.onRetire} onCancel={() => setRetiring(false)} /> : null}
      </div>
      {active ? (
        <div className="memory-record-actions">
          <button className="icon-btn" type="button" onClick={props.onTogglePin} aria-label={record.pinned ? "Unpin" : "Pin"}
            title={record.pinned ? "Unpin: look it up only when needed" : "Pin: load it into every task"}>
            {record.pinned ? <PinOff size={15} /> : <Pin size={15} />}
          </button>
          <button className="icon-btn" type="button" onClick={props.onEdit} aria-label="Edit" title="Edit"><Pencil size={15} /></button>
          <button className="icon-btn" type="button" onClick={() => setRetiring(true)} aria-label="Retire" title="Retire"><Archive size={15} /></button>
        </div>
      ) : null}
    </div>
  );
}
