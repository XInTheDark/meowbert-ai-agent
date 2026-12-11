import { ArrowLeft, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { MemoryDiffLine, MemoryHistoryStepDetail, MemoryRecordChange } from "@meowbert/shared/memory-history-types";
import { formatWhen, stepTitle } from "../memoryText";
import { displayPath, recordChangeKind } from "./historyText";

interface HistoryStepPanelProps {
  detail: MemoryHistoryStepDetail;
  workspaceId: string;
  projectId: string | null;
  projectNames: Map<string, string>;
  userId: string | null;
  onBack: () => void;
  onRestore: () => void;
}

const SIGN = { add: "+ ", del: "- ", context: "  " } as const;

// Hunk headers mean nothing to a reader; a gap marks lines skipped between them.
function Diff({ lines }: { lines: MemoryDiffLine[] }) {
  return (
    <div className="memory-diff">
      {lines.map((line, index) => line.kind === "hunk"
        ? index > 0 ? <div key={index} className="gap">⋯</div> : null
        : <div key={index} className={line.kind}>{`${SIGN[line.kind]}${line.text}`}</div>)}
    </div>
  );
}

function RecordDiff({ change }: { change: MemoryRecordChange }) {
  const lines: MemoryDiffLine[] = [
    ...(change.before ? [{ kind: "del" as const, text: change.before.value }] : []),
    ...(change.after ? [{ kind: "add" as const, text: change.after.value }] : [])
  ];
  const pin = change.before && change.after && change.before.pinned !== change.after.pinned ? (change.after.pinned ? ", pinned" : ", unpinned") : "";
  return (
    <>
      <p className="memory-changed">{change.key} <small>record {recordChangeKind(change)}{pin}</small></p>
      <Diff lines={lines} />
    </>
  );
}

export function HistoryStepPanel(props: HistoryStepPanelProps) {
  const { step, files, records } = props.detail;
  return (
    <article className="memory-panel">
      <header className="memory-panel-head">
        <button className="icon-btn memory-back" type="button" aria-label="Back to the list" onClick={props.onBack}><ArrowLeft size={16} /></button>
        <div className="memory-panel-title">
          <h3>{stepTitle(step, props.userId)}</h3>
          <p className="memory-meta">
            {formatWhen(step.at)}
            {step.taskId && step.projectId ? <>. <Link className="memory-link" to={`/app/${props.workspaceId}/projects/${step.projectId}/tasks/${step.taskId}`}>Open task</Link></> : null}
          </p>
        </div>
        {step.parentId ? <button className="btn ghost" type="button" onClick={props.onRestore}><Undo2 size={15} /> Restore to before this</button> : null}
      </header>
      <div className="memory-panel-body">
        {files.map((file) => (
          <div key={file.path}>
            <p className="memory-changed">{displayPath(file.path, props.projectId, props.projectNames)} <small>{file.status}</small></p>
            {file.binary ? <p className="memory-meta">Not a text file.</p> : <Diff lines={file.lines} />}
            {file.truncated ? <p className="memory-meta">Only the first lines are shown.</p> : null}
          </div>
        ))}
        {records.map((change) => <RecordDiff key={`${change.projectId ?? ""}:${change.key}`} change={change} />)}
        {files.length === 0 && records.length === 0 ? <p className="muted-text">Nothing here changed in this step.</p> : null}
      </div>
    </article>
  );
}
