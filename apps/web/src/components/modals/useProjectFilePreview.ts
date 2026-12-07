import { useCallback, useEffect, useState } from "react";
import type { ApiClient } from "../../lib/api";
import type { EnvironmentFileEntry, EnvironmentFilePreview } from "../../lib/types";

/** The preview of one project file shown beside the picker listing. */
export function useProjectFilePreview(api: ApiClient, projectId: string | null) {
  const [filePreview, setFilePreview] = useState<EnvironmentFilePreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);

  const loadPreview = useCallback(async (relativePath: string) => {
    if (!projectId) {
      return;
    }

    setIsLoadingPreview(true);
    try {
      const preview = await api.get<EnvironmentFilePreview>(
        `/api/projects/${projectId}/files/content?path=${encodeURIComponent(relativePath)}`
      );
      setFilePreview(preview);
    } catch {
      setFilePreview(null);
    } finally {
      setIsLoadingPreview(false);
    }
  }, [api, projectId]);

  return { filePreview, setFilePreview, isLoadingPreview, loadPreview };
}

export type ProjectFilePreview = ReturnType<typeof useProjectFilePreview>;

/** Previews the selected entry while exactly one file is selected, and clears the preview otherwise. */
export function useLoadSelectedFilePreview(input: {
  isOpen: boolean;
  entries: EnvironmentFileEntry[];
  selectedPaths: Set<string>;
  preview: ProjectFilePreview;
}): void {
  const { entries, isOpen, selectedPaths } = input;
  const { loadPreview, setFilePreview } = input.preview;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    if (selectedPaths.size !== 1) {
      setFilePreview(null);
      return;
    }

    const path = Array.from(selectedPaths)[0];
    const entry = entries.find((candidate) => candidate.relativePath === path);
    if (!entry || entry.kind !== "file") {
      setFilePreview(null);
      return;
    }

    void loadPreview(path);
  }, [entries, loadPreview, isOpen, selectedPaths]);
}
