import { useEffect, useState } from "react";
import type { MemoryHistoryStep, MemoryRestorePlan } from "@meowbert/shared/memory-history-types";
import type { ApiClient } from "../../../../lib/api";
import { MemoryDialog } from "../MemoryDialog";
import { countText, formatWhen, stepTitle } from "../memoryText";
import { displayPath, restoreFileText, restoreRecordText } from "./historyText";

interface RestoreDialogProps {
  api: ApiClient;
  workspaceId: string;
  projectId: string | null;
  scopeName: string;
  projectNames: Map<string, string>;
  step: MemoryHistoryStep;
  userId: string | null;
  onClose: () => void;
  onRestored: () => void;
}

function useRestore(props: RestoreDialogProps) {
  const [plan, setPlan] = useState<MemoryRestorePlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const base = `/api/workspaces/${props.workspaceId}/memory/history/${props.step.id}`;
  const { api, projectId } = props;

  useEffect(() => {
    let current = true;
    api.post<{ plan: MemoryRestorePlan }>(`${base}/restore-preview`, { projectId })
      .then((response) => { if (current) setPlan(response.plan); })
      .catch((previewError) => { if (current) setError(previewError instanceof Error ? previewError.message : "Unable to check what would change."); });
    return () => { current = false; };
  }, [api, base, projectId]);

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`${base}/restore`, { projectId });
      props.onRestored();
    } catch (restoreError) {
      setError(restoreError instanceof Error ? restoreError.message : "Unable to restore.");
      setBusy(false);
    }
  };
  return { plan, error, busy, restore };
}

function PlanRows({ plan, projectId, projectNames }: { plan: MemoryRestorePlan; projectId: string | null; projectNames: Map<string, string> }) {
  return (
    <div>
      {plan.files.map((file) => (
        <div className="memory-plan" key={file.path}><code>{displayPath(file.path, projectId, projectNames)}</code><span>{restoreFileText[file.action]}</span></div>
      ))}
      {plan.records.map((change) => (
        <div className="memory-plan" key={`${change.projectId ?? ""}:${change.key}`}><code>{change.key}</code><span>{restoreRecordText(change)}</span></div>
      ))}
    </div>
  );
}

export function RestoreDialog(props: RestoreDialogProps) {
  const { plan, error, busy, restore } = useRestore(props);
  const empty = plan !== null && plan.files.length === 0 && plan.records.length === 0;
  return (
    <MemoryDialog title={`Restore ${props.scopeName} memory to before “${stepTitle(props.step, props.userId)}”?`} onClose={props.onClose}>
      <p className="muted-text">That was {formatWhen(props.step.at)}.</p>
      {!plan && !error ? <p className="muted-text">Checking what would change…</p> : null}
      {plan ? <PlanRows plan={plan} projectId={props.projectId} projectNames={props.projectNames} /> : null}
      {empty ? <p>Everything already matches that point.</p> : plan ? (
        <p className="muted-text">
          {props.projectId ? "Workspace memory and other Projects stay as they are. " : "Projects created since then stay as they are. "}
          Your current memory is saved first, so you can undo this.
        </p>
      ) : null}
      {plan && plan.skipped.length > 0 ? <p className="muted-text">Left as is, too large to be saved: {plan.skipped.join(", ")}</p> : null}
      {plan && plan.runningTasks > 0 && !empty ? (
        <p className="memory-warning">{countText(plan.runningTasks, "task")} still running. {plan.runningTasks === 1 ? "It" : "They"} loaded the current memory and may write some of it again.</p>
      ) : null}
      {error ? <p className="error-text" role="alert">{error}</p> : null}
      <div className="memory-actions-end">
        <button className="btn ghost" type="button" onClick={props.onClose}>Cancel</button>
        <button className="btn primary" type="button" disabled={!plan || empty || busy} onClick={() => void restore()}>{busy ? "Restoring…" : "Restore"}</button>
      </div>
    </MemoryDialog>
  );
}
