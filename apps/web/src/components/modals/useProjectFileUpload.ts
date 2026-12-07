import { useCallback, useRef, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { ApiClient } from "../../lib/api";
import type { PlatformAdapter, PlatformCapabilities } from "../../desktop/platform";
import type { ProjectFileListing } from "./useProjectFileListing";

interface UploadedProjectFilePayload {
  file: {
    relativePath: string;
  };
}

interface UseProjectFileUploadInput {
  api: ApiClient;
  projectId: string | null;
  listing: ProjectFileListing;
  setSelectedPaths: Dispatch<SetStateAction<Set<string>>>;
  platform: PlatformAdapter;
  capabilities: PlatformCapabilities;
}

/** Uploads files into the listed project folder, then selects what was uploaded. */
export function useProjectFileUpload(input: UseProjectFileUploadInput) {
  const { api, capabilities, listing, platform, projectId, setSelectedPaths } = input;
  const { cwd, loadFiles, setError, setStatusText } = listing;
  const [isUploading, setIsUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const uploadFiles = useCallback(async (files: FileList | File[] | null) => {
    if (!projectId || !files || files.length === 0) {
      return;
    }

    setIsUploading(true);
    setError(null);
    setStatusText(null);

    try {
      const normalizedFiles = Array.from(files);
      const uploadedPaths: string[] = [];

      for (const file of normalizedFiles) {
        const formData = new FormData();
        formData.append("file", file);
        const query = cwd ? `?path=${encodeURIComponent(cwd)}` : "";
        const response = await api.postForm<UploadedProjectFilePayload>(
          `/api/projects/${projectId}/files/upload${query}`,
          formData
        );
        uploadedPaths.push(response.file.relativePath);
      }

      await loadFiles(cwd);
      setSelectedPaths(new Set(uploadedPaths));
      setStatusText(normalizedFiles.length === 1 ? "File uploaded to project." : `${normalizedFiles.length} files uploaded to project.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  }, [api, cwd, loadFiles, projectId]);

  const handleUploadPicker = useCallback(async () => {
    if (isUploading) {
      return;
    }

    if (capabilities.supportsNativeFileDialogs) {
      const files = await platform.pickFiles();
      if (files.length > 0) {
        await uploadFiles(files);
      }
      return;
    }

    fileInputRef.current?.click();
  }, [capabilities.supportsNativeFileDialogs, isUploading, platform, uploadFiles]);

  return { isUploading, fileInputRef, uploadFiles, handleUploadPicker };
}
