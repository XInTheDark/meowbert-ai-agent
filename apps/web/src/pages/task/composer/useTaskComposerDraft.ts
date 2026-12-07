import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TaskAttachment, TaskToolOptions } from "../../../lib/types";
import {
  getTaskInputDraftForEnvironment,
  normalizeToolOptions,
  readTaskInputDrafts,
  shouldRotateRestoredComposerTaskId,
  updateTaskInputDraftForEnvironment,
  writeTaskInputDrafts,
  type TaskInputDraft
} from "../../../task/taskInputDrafts";

function createPendingTaskId(): string {
  return crypto.randomUUID();
}

function haveMatchingAttachments(left: TaskAttachment[], right: TaskAttachment[]): boolean {
  if (left.length !== right.length) {
    return false;
  }

  return left.every((attachment, index) => {
    const other = right[index];
    return other
      && attachment.id === other.id
      && attachment.kind === other.kind
      && attachment.label === other.label
      && attachment.content === other.content
      && attachment.relativePath === other.relativePath
      && attachment.sizeBytes === other.sizeBytes
      && attachment.forceInclude === other.forceInclude;
  });
}

interface UseTaskComposerDraftInput {
  activeEnvironmentId: string | null;
  workspaceMemoryEnabled: boolean;
  defaultToolset: Partial<TaskToolOptions> | null | undefined;
}

/**
 * The New Task draft of each project, saved to local storage. Every draft carries the id its task
 * will be created with; a restored draft without attachments gets a fresh id once per visit.
 */
export function useTaskComposerDraft(input: UseTaskComposerDraftInput) {
  const { activeEnvironmentId, workspaceMemoryEnabled } = input;
  const [draftsByEnvironment, setDraftsByEnvironment] = useState<Record<string, TaskInputDraft>>(() => readTaskInputDrafts());
  const rotatedRestoredComposerProjects = useRef<Set<string>>(new Set());
  const draftDefaults = useMemo(
    () => ({ memorySearch: workspaceMemoryEnabled, defaultToolset: input.defaultToolset ?? null }),
    [workspaceMemoryEnabled, input.defaultToolset]
  );
  const currentDraft = useMemo<TaskInputDraft>(
    () => getTaskInputDraftForEnvironment(draftsByEnvironment, activeEnvironmentId, draftDefaults),
    [activeEnvironmentId, draftDefaults, draftsByEnvironment]
  );

  const updateDraft = useCallback((updater: (current: TaskInputDraft) => TaskInputDraft) => {
    if (!activeEnvironmentId) {
      return;
    }

    setDraftsByEnvironment((current) =>
      updateTaskInputDraftForEnvironment(current, activeEnvironmentId, updater, draftDefaults)
    );
  }, [activeEnvironmentId, draftDefaults]);

  useEffect(() => {
    if (!activeEnvironmentId) {
      return;
    }

    const needsRotation = shouldRotateRestoredComposerTaskId(currentDraft)
      && !rotatedRestoredComposerProjects.current.has(activeEnvironmentId);
    if (!needsRotation && currentDraft.composerTaskId) {
      return;
    }

    rotatedRestoredComposerProjects.current.add(activeEnvironmentId);
    updateDraft((draft) => ({
      ...draft,
      composerTaskId: createPendingTaskId()
    }));
  }, [activeEnvironmentId, currentDraft, updateDraft]);

  useEffect(() => {
    writeTaskInputDrafts(draftsByEnvironment);
  }, [draftsByEnvironment]);

  const toolOptions = useMemo(
    () => ({
      ...currentDraft.toolOptions,
      memorySearch: workspaceMemoryEnabled ? currentDraft.toolOptions.memorySearch : false
    }),
    [currentDraft.toolOptions, workspaceMemoryEnabled]
  );

  /** Empties the sent draft and gives the next task a new id, saving it right away. */
  const clearSentDraft = useCallback((environmentId: string) => {
    const nextDraftsByEnvironment = updateTaskInputDraftForEnvironment(
      draftsByEnvironment,
      environmentId,
      (draft) => ({
        ...draft,
        prompt: "",
        attachments: [],
        toolOptions: normalizeToolOptions(undefined, draftDefaults),
        composerTaskId: createPendingTaskId(),
        quickMode: false
      }),
      draftDefaults
    );
    writeTaskInputDrafts(nextDraftsByEnvironment);
    setDraftsByEnvironment(nextDraftsByEnvironment);
  }, [draftDefaults, draftsByEnvironment]);

  const pendingTaskId = currentDraft.composerTaskId;
  return {
    currentDraft,
    draftDefaults,
    toolOptions,
    pendingTaskId,
    taskInputUploadPath: activeEnvironmentId && pendingTaskId ? `.meowbert/task-runs/${pendingTaskId}/inputs` : null,
    updateDraft,
    clearSentDraft
  };
}

export type TaskComposerDraft = ReturnType<typeof useTaskComposerDraft>;

/** Saves the uploaded attachments into the draft whenever they change. */
export function useSyncDraftAttachments(
  activeEnvironmentId: string | null,
  attachments: TaskAttachment[],
  updateDraft: TaskComposerDraft["updateDraft"]
): void {
  useEffect(() => {
    if (!activeEnvironmentId) {
      return;
    }

    updateDraft((draft) => (
      haveMatchingAttachments(draft.attachments, attachments)
        ? draft
        : {
          ...draft,
          attachments
        }
    ));
  }, [activeEnvironmentId, attachments, updateDraft]);
}
