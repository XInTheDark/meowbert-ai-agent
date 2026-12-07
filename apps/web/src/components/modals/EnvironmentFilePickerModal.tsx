import { useCallback, useMemo, type FormEvent } from "react";
import { ArrowUp, Home, Search, Upload, X } from "lucide-react";
import type { ApiClient } from "../../lib/api";
import { useAppRuntime } from "../../contexts/AppRuntimeContext";
import { buildDownloadUrl } from "../../lib/utils";
import {
  normalizeEnvironmentPathInput,
  sortEnvironmentFileEntries,
  type FileSortColumn
} from "../../environment/environmentFiles";
import type {
  EnvironmentFileEntry,
  TaskAttachment
} from "../../lib/types";
import { FileBrowserEntries } from "../files/FileBrowserEntries";
import { FilePreviewPane } from "../files/FilePreviewPane";
import { useEscapeToClose } from "./useEscapeToClose";
import { usePickerSelectionHandlers, usePickerSelectionState } from "./usePickerSelection";
import { usePickerSort } from "./usePickerSort";
import { useProjectFileListing } from "./useProjectFileListing";
import { useLoadSelectedFilePreview, useProjectFilePreview } from "./useProjectFilePreview";
import { useProjectFileUpload } from "./useProjectFileUpload";

interface EnvironmentFilePickerModalProps {
  api: ApiClient;
  token: string | null;
  projectId?: string | null;
  environmentId: string | null;
  isOpen: boolean;
  onClose: () => void;
  onSelect: (attachments: TaskAttachment[]) => void;
}

function toTaskAttachment(entry: EnvironmentFileEntry): TaskAttachment {
  return {
    id: crypto.randomUUID(),
    kind: entry.kind === "directory" ? "directory" : "file",
    label: entry.name,
    content: entry.relativePath,
    relativePath: entry.relativePath,
    sizeBytes: entry.sizeBytes
  };
}

export function EnvironmentFilePickerModal(props: EnvironmentFilePickerModalProps) {
  const targetEnvironmentId = props.projectId ?? props.environmentId;
  const { platform, capabilities } = useAppRuntime();
  const sort = usePickerSort<FileSortColumn>("name");
  const { sortColumn, sortDirection, handleSortToggle, renderSortIndicator } = sort;
  const selection = usePickerSelectionState();
  const { selectedPaths, setSelectedPaths, resetSelection } = selection;
  const preview = useProjectFilePreview(props.api, targetEnvironmentId);
  const { filePreview, isLoadingPreview, setFilePreview } = preview;
  const leaveFolder = useCallback(() => {
    resetSelection();
    setFilePreview(null);
  }, [resetSelection, setFilePreview]);
  const listing = useProjectFileListing({
    api: props.api,
    projectId: targetEnvironmentId,
    isOpen: props.isOpen,
    onFolderLeave: leaveFolder,
    onOpen: sort.resetSort
  });
  const { entries, error, isLoadingList, loadFiles, nameFilter, parentPath, pathInput, setNameFilter, setPathInput, statusText } = listing;

  const sortedEntries = useMemo(() => {
    const needle = nameFilter.trim().toLowerCase();
    const sorted = sortEnvironmentFileEntries(entries, sortColumn, sortDirection);
    return needle ? sorted.filter((entry) => entry.name.toLowerCase().includes(needle)) : sorted;
  }, [entries, nameFilter, sortColumn, sortDirection]);
  const selectedAttachableEntries = useMemo(
    () => sortedEntries.filter(
      (entry) => selectedPaths.has(entry.relativePath) && (entry.kind === "file" || entry.kind === "directory")
    ),
    [selectedPaths, sortedEntries]
  );
  const selectedEntry = selectedPaths.size === 1
    ? sortedEntries.find((entry) => selectedPaths.has(entry.relativePath)) ?? null
    : null;
  const { allEntriesSelected, handleEntryCheckboxClick, handleEntryClick, handleToggleSelectAll } = usePickerSelectionHandlers({
    selection,
    entries,
    sortedEntries
  });

  useEscapeToClose(props.isOpen, props.onClose);
  useLoadSelectedFilePreview({ isOpen: props.isOpen, entries, selectedPaths, preview });

  const handleEntryDoubleClick = useCallback((entry: EnvironmentFileEntry) => {
    if (entry.kind === "directory") {
      void loadFiles(entry.relativePath);
      return;
    }

    if (entry.kind === "file") {
      props.onSelect([toTaskAttachment(entry)]);
      props.onClose();
    }
  }, [loadFiles, props]);

  const handlePathSubmit = useCallback((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void loadFiles(normalizeEnvironmentPathInput(pathInput));
  }, [loadFiles, pathInput]);

  const { fileInputRef, handleUploadPicker, isUploading, uploadFiles } = useProjectFileUpload({
    api: props.api,
    projectId: targetEnvironmentId,
    listing,
    setSelectedPaths,
    platform,
    capabilities
  });

  if (!props.isOpen) {
    return null;
  }

  return (
    <div className="environment-file-picker-overlay" onClick={props.onClose}>
      <div
        className="environment-file-picker-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="environment-file-picker-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="environment-file-picker-header">
          <div>
            <h2 id="environment-file-picker-title">Project files</h2>
            <p className="environment-file-picker-subtitle">Pick existing files or folders, or upload new files into the project.</p>
          </div>
          <button type="button" className="legal-close" onClick={props.onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="environment-file-picker-body">
          <article className="section-card files-layout-card environment-file-picker-card">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              style={{ display: "none" }}
              onChange={(event) => {
                void uploadFiles(event.target.files);
              }}
            />
            <div className="section-head files-toolbar environment-file-picker-toolbar">
              <div className="files-toolbar-left">
                <button
                  className="btn ghost icon-btn"
                  type="button"
                  disabled={parentPath === null || isLoadingList}
                  onClick={() => void loadFiles(parentPath ?? "")}
                  title="Up"
                >
                  <ArrowUp size={18} />
                </button>
                <button
                  className="btn ghost icon-btn"
                  type="button"
                  disabled={isLoadingList}
                  onClick={() => void loadFiles("")}
                  title="Project root"
                >
                  <Home size={18} />
                </button>
                <div className="files-toolbar-divider" />
                <form className="files-path-form" onSubmit={handlePathSubmit}>
                  <div className="files-path-scroll">
                    <input
                      className="files-path-input"
                      value={pathInput}
                      onChange={(event) => setPathInput(event.target.value)}
                      placeholder="/"
                      aria-label="Current project path"
                    />
                  </div>
                </form>
              </div>
              <div className="files-toolbar-actions row-actions">
                <label className="picker-filter">
                  <Search size={14} aria-hidden="true" />
                  <input value={nameFilter} onChange={(event) => setNameFilter(event.target.value)} placeholder="Filter this folder" aria-label="Filter this folder" />
                </label>
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => {
                    void handleUploadPicker();
                  }}
                  disabled={isUploading}
                >
                  <Upload size={16} />
                  {isUploading ? "Uploading..." : "Upload here"}
                </button>
              </div>
            </div>

            <div className="files-main environment-file-picker-main">
              <FileBrowserEntries
                isLoadingList={isLoadingList}
                entries={entries}
                sortedEntries={sortedEntries}
                viewMode="list"
                selectedPaths={selectedPaths}
                allEntriesSelected={allEntriesSelected}
                onToggleSelectAll={handleToggleSelectAll}
                onSortToggle={handleSortToggle}
                renderSortIndicator={renderSortIndicator}
                onEntryClick={handleEntryClick}
                onEntryDoubleClick={handleEntryDoubleClick}
                onContextMenu={(event) => {
                  event.preventDefault();
                }}
                onCheckboxClick={handleEntryCheckboxClick}
              />
              <FilePreviewPane
                selectedEntry={selectedEntry}
                filePreview={filePreview}
                selectedCount={selectedPaths.size}
                isLoadingPreview={isLoadingPreview}
                previewDownloadUrl={selectedEntry && targetEnvironmentId ? buildDownloadUrl(targetEnvironmentId, selectedEntry.relativePath) : null}
                previewToken={props.token}
                liveSyncStatus={null}
                isLiveSyncStatusLoading={false}
                isLiveSyncMutating={false}
                onClose={() => setSelectedPaths(new Set())}
              />
            </div>
          </article>
        </div>

        <div className="environment-file-picker-footer">
          <div className="environment-file-picker-status-group">
            {error ? <p className="error-text environment-file-picker-status">{error}</p> : null}
            {!error && statusText ? <p className="muted-text environment-file-picker-status">{statusText}</p> : null}
            {!error && !statusText ? (
              <p className="muted-text environment-file-picker-status">
                {selectedAttachableEntries.length > 0
                  ? `${selectedAttachableEntries.length} item${selectedAttachableEntries.length === 1 ? "" : "s"} selected`
                  : "Select one or more files or folders to attach"}
              </p>
            ) : null}
          </div>
          <div className="row-actions">
            <button type="button" className="btn ghost" onClick={props.onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={selectedAttachableEntries.length === 0}
              onClick={() => {
                props.onSelect(selectedAttachableEntries.map(toTaskAttachment));
                props.onClose();
              }}
            >
              Attach selected
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
