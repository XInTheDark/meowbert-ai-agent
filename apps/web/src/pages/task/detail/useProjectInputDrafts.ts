import { useEffect, useMemo, useState } from "react";
import { readTaskInputDrafts, writeTaskInputDrafts, type TaskInputDraft } from "../../../task/taskInputDrafts";

/** The composer drafts saved per project in local storage, written back whenever they change. */
export function useProjectInputDrafts(workspaceMemoryEnabled: boolean) {
  const [draftsByProject, setDraftsByProject] = useState<Record<string, TaskInputDraft>>(() => readTaskInputDrafts());
  const draftDefaults = useMemo(() => ({ memorySearch: workspaceMemoryEnabled }), [workspaceMemoryEnabled]);
  useEffect(() => writeTaskInputDrafts(draftsByProject), [draftsByProject]);
  return { draftsByProject, setDraftsByProject, draftDefaults };
}
