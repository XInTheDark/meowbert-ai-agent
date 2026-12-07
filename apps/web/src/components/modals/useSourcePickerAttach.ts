import { useCallback, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { ApiClient } from "../../lib/api";
import type { TaskAttachment } from "../../lib/types";
import { getDirectGoogleWorkspaceEntries } from "../../sources/googleWorkspaceAttachments";
import { toTaskAttachmentFromSourceAttachment } from "../../sources/sourceAttachments";
import type {
  SourceFileEntry,
  WorkspaceSourceAttachedFile,
  WorkspaceSourceAttachResponse,
  WorkspaceSourceSummary
} from "../../sources/sourceTypes";
import { TASK_FILE_DESTINATION_PENDING_MESSAGE } from "../../task/taskFileDestinations";
import type { GoogleWorkspaceAttachmentMode } from "./GoogleWorkspaceAttachmentModeDialog";
import type { SourceAttachOptions } from "./useSourceAttachOptions";

export interface SourcePickerAttachTarget {
  api: ApiClient;
  workspaceId: string | null;
  projectId: string | null;
  taskId?: string | null;
  source: WorkspaceSourceSummary | null;
  destinationPath: string | null;
  createDirectories?: boolean;
  toAttachmentPath?: (uploaded: WorkspaceSourceAttachedFile) => string;
  onSelect: (attachments: TaskAttachment[]) => void;
  onClose: () => void;
}

interface UseSourcePickerAttachInput {
  target: SourcePickerAttachTarget;
  options: SourceAttachOptions;
  setSelectedPaths: Dispatch<SetStateAction<Set<string>>>;
  setError: (error: string | null) => void;
  setStatusText: (statusText: string | null) => void;
}

function describePartialAttachFailure(attachedCount: number, failedEntry: SourceFileEntry, failureMessage: string | null): string {
  return `${attachedCount > 0 ? `Attached ${attachedCount} item${attachedCount === 1 ? "" : "s"}. ` : ""}`
    + `Could not attach ${failedEntry.name}: ${failureMessage ?? "The source attachment failed."}`;
}

/** Attaches picked source items to the project one by one, stopping at the first failure. */
export function useSourcePickerAttach(input: UseSourcePickerAttachInput) {
  const { options, setError, setSelectedPaths, setStatusText, target } = input;
  const { fileMode, setPendingGoogleWorkspaceEntries } = options;
  const [isAttaching, setIsAttaching] = useState(false);

  const attachEntries = useCallback(async (entries: SourceFileEntry[], googleWorkspaceMode: GoogleWorkspaceAttachmentMode) => {
    const { api, projectId, source, workspaceId } = target;
    if (!workspaceId || !projectId || !source) {
      return;
    }
    setIsAttaching(true);
    setError(null);
    setStatusText(null);
    const directEntries = new Set(getDirectGoogleWorkspaceEntries({ source, entries }).map((entry) => entry.id));
    const uploadedFiles: WorkspaceSourceAttachResponse[] = [];
    let failedEntry: SourceFileEntry | null = null;
    let failureMessage: string | null = null;
    try {
      for (const sourceEntry of entries) {
        try {
          uploadedFiles.push(await api.post<WorkspaceSourceAttachResponse>(
            `/api/workspaces/${workspaceId}/sources/${source.id}/attach`,
            {
              environmentId: projectId,
              taskId: target.taskId ?? undefined,
              itemId: sourceEntry.id,
              fileMode,
              googleWorkspaceMode: googleWorkspaceMode === "direct" && directEntries.has(sourceEntry.id) ? "direct" : "office",
              destinationPath: target.destinationPath,
              createDirectories: target.createDirectories === true
            }
          ));
        } catch (attachError) {
          failedEntry = sourceEntry;
          failureMessage = attachError instanceof Error ? attachError.message : String(attachError);
          break;
        }
      }

      if (uploadedFiles.length > 0) {
        target.onSelect(uploadedFiles.map((response) => (
          toTaskAttachmentFromSourceAttachment(response.attachment, target.toAttachmentPath)
        )));
        const attachedIds = new Set(entries.slice(0, uploadedFiles.length).map((entry) => entry.id));
        setSelectedPaths((current) => new Set(Array.from(current).filter((id) => !attachedIds.has(id))));
      }

      if (failedEntry) {
        setError(describePartialAttachFailure(uploadedFiles.length, failedEntry, failureMessage));
        return;
      }

      target.onClose();
    } finally {
      setIsAttaching(false);
    }
  }, [fileMode, target]);

  /** Attaches right away, or first asks how to attach any Google Workspace files among `entries`. */
  const requestAttach = useCallback((entries: SourceFileEntry[]) => {
    if (!target.destinationPath) {
      setError(TASK_FILE_DESTINATION_PENDING_MESSAGE);
      return;
    }
    if (getDirectGoogleWorkspaceEntries({ source: target.source, entries }).length > 0) {
      setPendingGoogleWorkspaceEntries(entries);
      return;
    }
    void attachEntries(entries, "office");
  }, [attachEntries, target.destinationPath, target.source]);

  return { isAttaching, attachEntries, requestAttach };
}
