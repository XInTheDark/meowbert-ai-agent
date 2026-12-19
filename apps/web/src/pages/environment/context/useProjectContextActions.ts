import { useCallback, useState } from "react";
import { buildHostFolderEntryPath, parseHostFolderEntryPath } from "@meowbert/shared/host-folders";
import { useAppRuntime } from "../../../contexts/AppRuntimeContext";
import { useWorkspaceApp } from "../../../contexts/WorkspaceContext";
import type { FileDeleteResponse, HostFolderLink, TaskAttachment } from "../../../lib/types";
import {
  buildProjectContextPath,
  getProjectContextNotes,
  normalizeProjectJsonPayload,
  removeProjectContextNotes,
  setProjectContextNote
} from "../../../lib/utils";
import { buildViewerUploadQuery, planViewerUploads, selectionIncludesFolder } from "../../../project/fileUploadPlanning";
import { buildContextSourceNoteFilename } from "./contextPaths";
import type { ProjectContextListing } from "./useProjectContextListing";

interface UseProjectContextActionsOptions {
  projectId: string | null;
  projectPayload: Record<string, unknown>;
  listing: ProjectContextListing;
  resetSelection: () => void;
  setError: (error: string | null) => void;
}

function uploadedLabel(count: number, includesFolder: boolean): string {
  if (includesFolder) return "Context folder uploaded.";
  return count === 1 ? "Context file uploaded." : `${count} context files uploaded.`;
}

function confirmContextRemovalMessage(filePaths: string[], hostLinkIds: string[]): string {
  if (filePaths.length === 0) {
    return hostLinkIds.length === 1
      ? "Unlink this host folder from project context? Files on your computer won't be deleted."
      : `Unlink ${hostLinkIds.length} host folders from project context? Files on your computer won't be deleted.`;
  }
  if (hostLinkIds.length > 0) {
    return `Remove ${filePaths.length} item(s) and unlink ${hostLinkIds.length} host folder(s) from project context? Files in host folders won't be deleted.`;
  }
  return filePaths.length === 1
    ? `Remove ${filePaths[0]} from project context?`
    : `Remove ${filePaths.length} selected item(s) from project context?`;
}

// Everything that changes the project's context: uploads, removals (with their notes),
// host folder links, notes, new text files and notes imported from connected sources.
export function useProjectContextActions(options: UseProjectContextActionsOptions) {
  const { platform } = useAppRuntime();
  const workspaceApp = useWorkspaceApp();
  const { api, setFlash } = workspaceApp;
  const patchProject = workspaceApp.patchProject ?? workspaceApp.patchEnvironment;
  const { projectId, projectPayload, listing, resetSelection, setError } = options;
  const { cwd, loadEntries } = listing;
  const contextPath = buildProjectContextPath(cwd);
  const [isUploading, setIsUploading] = useState(false);

  const uploadFiles = useCallback(async (files: FileList | File[] | null): Promise<void> => {
    if (!projectId) return;
    const uploadPlans = planViewerUploads(contextPath, files);
    if (uploadPlans.length === 0) return;

    setIsUploading(true);
    setError(null);
    try {
      for (const upload of uploadPlans) {
        const formData = new FormData();
        formData.append("file", upload.file);
        await api.postForm(`/api/projects/${projectId}/files/upload${buildViewerUploadQuery(upload)}`, formData);
      }
      await loadEntries(cwd);
      setFlash({ tone: "success", text: uploadedLabel(uploadPlans.length, selectionIncludesFolder(uploadPlans)) });
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsUploading(false);
    }
  }, [api, contextPath, cwd, loadEntries, projectId, setError, setFlash]);

  const attachHostFolder = useCallback(async (): Promise<void> => {
    if (!projectId) return;
    setError(null);
    try {
      const picked = await platform.pickHostFolder();
      if (!picked) return;
      await api.post<{ item: HostFolderLink }>(`/api/projects/${projectId}/host-folders`, {
        deviceId: picked.deviceId,
        grantId: picked.grantId,
        name: picked.name,
        hostPath: picked.hostPath
      });
      await loadEntries("");
      setFlash({ tone: "success", text: `Linked host folder "${picked.name}" to context.` });
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  }, [api, loadEntries, platform, projectId, setError, setFlash]);

  const revealHostFolder = useCallback(async (link: HostFolderLink): Promise<void> => {
    setError(null);
    const result = await platform.revealPath({ absolutePath: link.hostPath });
    if (!result.ok) {
      setError(result.error ?? "Could not open folder on this computer.");
    }
  }, [platform, setError]);

  const deletePaths = useCallback(async (paths: string[]): Promise<void> => {
    if (!projectId || paths.length === 0) return;
    const hostLinkIds: string[] = [];
    const filePaths: string[] = [];
    for (const candidate of paths) {
      const linkId = parseHostFolderEntryPath(candidate);
      if (linkId) {
        hostLinkIds.push(linkId);
      } else {
        filePaths.push(candidate);
      }
    }
    if (!window.confirm(confirmContextRemovalMessage(filePaths, hostLinkIds))) return;

    setError(null);
    try {
      let removedCount = 0;
      if (filePaths.length > 0) {
        const result = await api.post<FileDeleteResponse>(`/api/projects/${projectId}/files/delete`, { paths: filePaths });
        listing.removeEntries(result.deletedPaths);
        removedCount += result.deletedCount;
      }
      for (const linkId of hostLinkIds) {
        await api.delete(`/api/projects/${projectId}/host-folders/${linkId}`);
        listing.removeEntries([buildHostFolderEntryPath(linkId)]);
        removedCount += 1;
      }
      resetSelection();
      if (filePaths.length > 0) {
        const notesToRemove = Object.keys(getProjectContextNotes(projectPayload)).filter((notePath) => (
          filePaths.some((targetPath) => notePath === targetPath || notePath.startsWith(`${targetPath}/`))
        ));
        if (notesToRemove.length > 0) {
          await patchProject(projectId, {
            jsonPayload: normalizeProjectJsonPayload(removeProjectContextNotes(projectPayload, notesToRemove))
          });
        }
      }
      await loadEntries(cwd);
      const text = filePaths.length === 0
        ? (removedCount === 1 ? "Unlinked host folder from context." : `Unlinked ${removedCount} host folders from context.`)
        : (removedCount === 1 ? "Removed 1 item from context." : `Removed ${removedCount} items from context.`);
      setFlash({ tone: "success", text });
    } catch (error) {
      // Deletion may have succeeded before note cleanup or storage accounting failed.
      await loadEntries(cwd);
      setError(error instanceof Error ? error.message : String(error));
    }
  }, [api, cwd, listing, loadEntries, patchProject, projectId, projectPayload, resetSelection, setError, setFlash]);

  const saveNote = useCallback(async (relativePath: string, note: string | null): Promise<void> => {
    if (!projectId) return;
    await patchProject(projectId, {
      jsonPayload: normalizeProjectJsonPayload(setProjectContextNote(projectPayload, relativePath, note))
    });
    listing.setEntryNote(relativePath, note);
    setFlash({ tone: "success", text: note ? "Context note saved." : "Context note removed." });
  }, [listing, patchProject, projectId, projectPayload, setFlash]);

  const createTextFile = useCallback(async (name: string, content: string): Promise<void> => {
    if (!projectId) return;
    setError(null);
    await api.post(`/api/projects/${projectId}/files/text?path=${encodeURIComponent(contextPath)}`, { name, content });
    await loadEntries(cwd);
    setFlash({ tone: "success", text: "Context text file created." });
  }, [api, contextPath, cwd, loadEntries, projectId, setError, setFlash]);

  const importSourceAttachments = useCallback(async (attachments: TaskAttachment[]): Promise<void> => {
    if (!projectId) return;
    setError(null);
    try {
      const noteAttachments = attachments.filter((attachment) => attachment.kind === "note");
      for (const [index, attachment] of noteAttachments.entries()) {
        await api.post(`/api/projects/${projectId}/files/text?path=${encodeURIComponent(contextPath)}`, {
          name: buildContextSourceNoteFilename(attachment.label, index),
          content: attachment.content
        });
      }
      await loadEntries(cwd);
      setFlash({
        tone: "success",
        text: attachments.length === 1 ? "Imported 1 source item into context." : `Imported ${attachments.length} source items into context.`
      });
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  }, [api, contextPath, cwd, loadEntries, projectId, setError, setFlash]);

  return { isUploading, uploadFiles, attachHostFolder, revealHostFolder, deletePaths, saveNote, createTextFile, importSourceAttachments };
}
