import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import type { ApiClient } from "../../../lib/api";
import type { ProjectCanvasResponse, ProjectCanvasSummary, TaskAttachment } from "../../../lib/types";
import { normalizeCanvasToolOptions } from "../../../task/taskInputDrafts";
import type { TaskComposerDraft } from "./useTaskComposerDraft";

export function buildCanvasAttachment(canvas: ProjectCanvasSummary): TaskAttachment {
  return {
    id: crypto.randomUUID(),
    kind: "canvas",
    label: canvas.name,
    content: `Canvas: ${canvas.name}`,
    relativePath: canvas.rootPath
  };
}

/**
 * The project canvas a new task works on. Opening the composer with `?canvasMode=1` turns on the
 * canvas tool, and with `&canvasId=` also attaches that canvas.
 */
export function useComposerCanvas(input: {
  api: ApiClient;
  activeEnvironmentId: string | null;
  updateDraft: TaskComposerDraft["updateDraft"];
}) {
  const { activeEnvironmentId, api, updateDraft } = input;
  const location = useLocation();
  const canvasSearchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const initialCanvasMode = canvasSearchParams.get("canvasMode") === "1";
  const queryCanvasId = canvasSearchParams.get("canvasId");
  const [selectedInteractiveCanvas, setSelectedInteractiveCanvas] = useState<ProjectCanvasSummary | null>(null);

  const enableCanvasWork = useCallback(() => {
    updateDraft((current) => ({
      ...current,
      quickMode: false,
      toolOptions: normalizeCanvasToolOptions({ ...current.toolOptions, interactiveCanvas: true })
    }));
  }, [updateDraft]);

  useEffect(() => {
    if (!initialCanvasMode || queryCanvasId) {
      return;
    }

    updateDraft((current) => ({
      ...current,
      toolOptions: normalizeCanvasToolOptions({ ...current.toolOptions, interactiveCanvas: true })
    }));
  }, [initialCanvasMode, queryCanvasId, updateDraft]);

  useEffect(() => {
    if (!initialCanvasMode || !queryCanvasId || !activeEnvironmentId) {
      return;
    }

    let cancelled = false;
    api.get<ProjectCanvasResponse>(`/api/projects/${activeEnvironmentId}/canvases/${queryCanvasId}`)
      .then((response) => {
        if (!cancelled) {
          setSelectedInteractiveCanvas(response.canvas);
          enableCanvasWork();
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedInteractiveCanvas(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeEnvironmentId, api, initialCanvasMode, queryCanvasId, updateDraft]);

  /** Works on `canvas` in the new task: attaches it and switches the draft into canvas mode. */
  const openInCanvasMode = useCallback((canvas: ProjectCanvasSummary, appendAttachments: (attachments: TaskAttachment[]) => void) => {
    setSelectedInteractiveCanvas(canvas);
    appendAttachments([buildCanvasAttachment(canvas)]);
    enableCanvasWork();
  }, [enableCanvasWork]);

  return { selectedInteractiveCanvas, openInCanvasMode };
}
