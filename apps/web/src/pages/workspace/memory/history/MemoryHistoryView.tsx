import { useState } from "react";
import { ArrowLeft } from "lucide-react";
import type { ApiClient } from "../../../../lib/api";
import { HistoryStepPanel } from "./HistoryStepPanel";
import { HistoryTimeline } from "./HistoryTimeline";
import { RestoreDialog } from "./RestoreDialog";
import { useMemoryHistory } from "./useMemoryHistory";

interface MemoryHistoryViewProps {
  api: ApiClient;
  workspaceId: string;
  projectId: string | null;
  scopeName: string;
  projectNames: Map<string, string>;
  userId: string | null;
  onClose: () => void;
  onRestored: () => void;
  onError: (text: string) => void;
}

export function MemoryHistoryView(props: MemoryHistoryViewProps) {
  const history = useMemoryHistory(props);
  const [detailOpen, setDetailOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  return (
    <>
      <div className="memory-head">
        <button className="icon-btn" type="button" aria-label="Back to Memory" onClick={props.onClose}><ArrowLeft size={18} /></button>
        <h2>History of {props.scopeName} memory</h2>
      </div>
      {history.loading && history.steps.length === 0 ? <p className="muted-text">Loading history…</p> : history.steps.length === 0 ? (
        <p className="muted-text">No saved versions yet. A version is saved when a task starts and ends, and after edits here.</p>
      ) : (
        <div className={`memory-split${detailOpen ? " detail-open" : ""}`}>
          <div className="memory-list">
            <HistoryTimeline steps={history.steps} selectedId={history.selectedId} userId={props.userId} hasMore={history.hasMore}
              onSelect={(id) => { history.select(id); setDetailOpen(true); }} onLoadMore={() => void history.loadMore()} />
          </div>
          <div className="memory-detail">
            {history.detail ? (
              <HistoryStepPanel detail={history.detail} workspaceId={props.workspaceId} projectId={props.projectId} projectNames={props.projectNames}
                userId={props.userId} onBack={() => setDetailOpen(false)} onRestore={() => setRestoring(true)} />
            ) : <p className="muted-text">Loading…</p>}
          </div>
        </div>
      )}
      {restoring && history.detail ? (
        <RestoreDialog api={props.api} workspaceId={props.workspaceId} projectId={props.projectId} scopeName={props.scopeName}
          projectNames={props.projectNames} step={history.detail.step} userId={props.userId} onClose={() => setRestoring(false)}
          onRestored={() => { setRestoring(false); props.onRestored(); void history.reload(); }} />
      ) : null}
    </>
  );
}
