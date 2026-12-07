import { useCallback, useMemo, useState } from "react";
import type { ApiClient } from "../../lib/api";
import type { EnvironmentFileEntry, TaskAttachment } from "../../lib/types";
import { FileBrowserEntries } from "../files/FileBrowserEntries";
import type { WorkspaceSourceAttachedFile, WorkspaceSourceSummary } from "../../sources/sourceTypes";
import { getDirectGoogleWorkspaceEntries } from "../../sources/googleWorkspaceAttachments";
import { SourceNoteAttachmentModal } from "./SourceNoteAttachmentModal";
import { GoogleWorkspaceAttachmentModeDialog } from "./GoogleWorkspaceAttachmentModeDialog";
import { sortSourceBrowserEntries, toSourceBrowserEntry, type SourcePickerSortColumn } from "./sourceFilePickerEntries";
import { SourceFilePickerDetailsPane } from "./SourceFilePickerDetailsPane";
import { SourceFilePickerPathRibbon } from "./SourceFilePickerPathRibbon";
import { SourceFilePickerToolbar } from "./SourceFilePickerToolbar";
import { useEscapeToClose } from "./useEscapeToClose";
import { usePickerSelectionHandlers, usePickerSelectionState } from "./usePickerSelection";
import { usePickerSort } from "./usePickerSort";
import { useLiveSyncFallback, useSourceAttachOptions } from "./useSourceAttachOptions";
import { useSourcePickerAttach } from "./useSourcePickerAttach";
import { useSourcePickerListing } from "./useSourcePickerListing";
import { useSourcePickerNavigation } from "./useSourcePickerNavigation";

interface SourceFilePickerModalProps {
  api: ApiClient;
  workspaceId: string | null;
  projectId?: string | null;
  environmentId: string | null;
  taskId?: string | null;
  source: WorkspaceSourceSummary | null;
  isOpen: boolean;
  onClose: () => void;
  onSelect: (attachments: TaskAttachment[]) => void;
  targetLabel?: string;
  destinationPath?: string | null;
  createDirectories?: boolean;
  toAttachmentPath?: (uploaded: WorkspaceSourceAttachedFile) => string;
}

export function SourceFilePickerModal(props: SourceFilePickerModalProps) {
  if (props.source?.attachmentMode === "note") {
    return (
      <SourceNoteAttachmentModal
        api={props.api}
        workspaceId={props.workspaceId}
        source={props.source}
        isOpen={props.isOpen}
        onClose={props.onClose}
        onSelect={props.onSelect}
        targetLabel={props.targetLabel}
      />
    );
  }

  return <SourceFilePickerFileModal {...props} />;
}

function SourceFilePickerFileModal(props: SourceFilePickerModalProps) {
  const sort = usePickerSort<SourcePickerSortColumn>("name");
  const selection = usePickerSelectionState();
  const { selectedPaths: selectedIds, setSelectedPaths: setSelectedIds } = selection;
  const attachOptions = useSourceAttachOptions(props.source);
  const { fileMode, liveFoldersOnly, pendingGoogleWorkspaceEntries, setPendingGoogleWorkspaceEntries } = attachOptions;
  const [isDetailsVisible, setIsDetailsVisible] = useState(false);
  const listing = useSourcePickerListing({
    api: props.api,
    workspaceId: props.workspaceId,
    source: props.source,
    isOpen: props.isOpen,
    sort,
    resetSelection: selection.resetSelection,
    onOpen: () => {
      setIsDetailsVisible(false);
      attachOptions.resetAttachOptions();
    }
  });
  const { error, isLoadingList, statusText, visibleSourceItems } = listing;

  const browserEntries = useMemo(() => visibleSourceItems.map(toSourceBrowserEntry), [visibleSourceItems]);
  const sortedEntries = useMemo(
    () => sortSourceBrowserEntries(browserEntries, sort.sortColumn, sort.sortDirection),
    [browserEntries, sort.sortColumn, sort.sortDirection]
  );
  const selectedSourceEntries = useMemo(() => visibleSourceItems.filter((entry) => (
    selectedIds.has(entry.id) && (liveFoldersOnly ? entry.kind === "folder" : entry.kind === "file" || fileMode === "live_sync")
  )), [fileMode, liveFoldersOnly, selectedIds, visibleSourceItems]);
  const selectedSourceEntry = selectedIds.size === 1
    ? visibleSourceItems.find((entry) => selectedIds.has(entry.id)) ?? null
    : null;
  const selectionHandlers = usePickerSelectionHandlers({ selection, entries: browserEntries, sortedEntries });
  const navigation = useSourcePickerNavigation({ source: props.source, listing, resetSort: sort.resetSort });
  const { attachEntries, isAttaching, requestAttach } = useSourcePickerAttach({
    target: {
      ...props,
      projectId: props.projectId ?? props.environmentId,
      destinationPath: props.destinationPath?.trim() || null
    },
    options: attachOptions,
    setSelectedPaths: setSelectedIds,
    setError: listing.setError,
    setStatusText: listing.setStatusText
  });

  useEscapeToClose(props.isOpen, props.onClose, pendingGoogleWorkspaceEntries !== null);
  useLiveSyncFallback(attachOptions);

  const handleEntryDoubleClick = useCallback((entry: EnvironmentFileEntry) => {
    const sourceEntry = visibleSourceItems.find((candidate) => candidate.id === entry.relativePath);
    if (sourceEntry?.kind === "folder") {
      navigation.openFolder(sourceEntry);
    } else if (sourceEntry?.kind === "file") {
      requestAttach([sourceEntry]);
    }
  }, [navigation.openFolder, requestAttach, visibleSourceItems]);

  const handleAttachSelected = () => {
    if (!props.workspaceId || !(props.projectId ?? props.environmentId) || !props.source || selectedSourceEntries.length === 0) {
      return;
    }
    requestAttach(selectedSourceEntries);
  };

  if (!props.isOpen || !props.source) {
    return null;
  }

  return (
    <div className="environment-file-picker-overlay" onClick={props.onClose}>
      <div
        className="environment-file-picker-modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Choose files from ${props.source.name}`}
        onClick={(event) => event.stopPropagation()}
      >
        {pendingGoogleWorkspaceEntries ? (
          <GoogleWorkspaceAttachmentModeDialog
            fileCount={getDirectGoogleWorkspaceEntries({
              source: props.source,
              entries: pendingGoogleWorkspaceEntries
            }).length}
            fileMode={fileMode}
            canAttachDirectly={props.source.connection.canWrite}
            onChoose={(googleWorkspaceMode) => {
              const entries = pendingGoogleWorkspaceEntries;
              setPendingGoogleWorkspaceEntries(null);
              void attachEntries(entries, googleWorkspaceMode);
            }}
            onCancel={() => setPendingGoogleWorkspaceEntries(null)}
          />
        ) : null}
        <div className="environment-file-picker-body source-file-picker-body">
          <article className="section-card files-layout-card environment-file-picker-card">
            <SourceFilePickerToolbar
              source={props.source}
              listing={listing}
              navigation={navigation}
              attachOptions={attachOptions}
              sortColumn={sort.sortColumn}
              isAttaching={isAttaching}
              isDetailsVisible={isDetailsVisible}
              onToggleDetails={() => setIsDetailsVisible((current) => !current)}
              onClose={props.onClose}
            />

            <SourceFilePickerPathRibbon
              sourceName={props.source.name}
              mode={listing.mode}
              breadcrumbs={listing.breadcrumbs}
              selectedEntry={selectedSourceEntry}
              selectedCount={selectedIds.size}
              searchQuery={listing.searchQuery}
              onNavigateToFolder={navigation.handleBreadcrumbNavigate}
            />

            <div className="files-main environment-file-picker-main">
              <FileBrowserEntries
                isLoadingList={isLoadingList}
                entries={browserEntries}
                sortedEntries={sortedEntries}
                viewMode="list"
                selectedPaths={selectedIds}
                allEntriesSelected={selectionHandlers.allEntriesSelected}
                onToggleSelectAll={selectionHandlers.handleToggleSelectAll}
                onSortToggle={sort.handleSortToggle}
                renderSortIndicator={sort.renderSortIndicator}
                onEntryClick={selectionHandlers.handleEntryClick}
                onEntryDoubleClick={handleEntryDoubleClick}
                onContextMenu={(event) => {
                  event.preventDefault();
                }}
                onCheckboxClick={selectionHandlers.handleEntryCheckboxClick}
              />

              {isDetailsVisible ? (
                <SourceFilePickerDetailsPane
                  source={props.source}
                  listing={listing}
                  attachOptions={attachOptions}
                  attachableCount={selectedSourceEntries.length}
                />
              ) : null}
            </div>
          </article>
        </div>

        <div className="environment-file-picker-footer">
          <div className="environment-file-picker-status-group">
            {error ? <p className="error-text environment-file-picker-status">{error}</p> : null}
            {!error && statusText ? <p className="muted-text environment-file-picker-status">{statusText}</p> : null}
            {!error && !statusText ? (
              <p className="muted-text environment-file-picker-status">
                Double-click a folder to browse, or attach the selected {fileMode === "live_sync" ? "items as live sync links" : "files"}.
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
              disabled={selectedSourceEntries.length === 0 || isAttaching}
              onClick={() => {
                void handleAttachSelected();
              }}
            >
              {isAttaching
                ? (fileMode === "live_sync" ? "Linking..." : "Importing...")
                : (fileMode === "live_sync" ? "Attach selected (Live)" : "Attach selected")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
