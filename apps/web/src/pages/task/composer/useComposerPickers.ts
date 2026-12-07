import { useState } from "react";
import type { WorkspaceSourceSummary } from "../../../sources/sourceTypes";

/** Which file picker the New Task composer has open: project files, canvases, or a source's files. */
export function useComposerPickers() {
  const [isEnvironmentFilePickerOpen, setIsEnvironmentFilePickerOpen] = useState(false);
  const [isCanvasPickerOpen, setIsCanvasPickerOpen] = useState(false);
  const [selectedSource, setSelectedSource] = useState<WorkspaceSourceSummary | null>(null);

  return {
    isEnvironmentFilePickerOpen,
    setIsEnvironmentFilePickerOpen,
    isCanvasPickerOpen,
    setIsCanvasPickerOpen,
    selectedSource,
    setSelectedSource
  };
}
