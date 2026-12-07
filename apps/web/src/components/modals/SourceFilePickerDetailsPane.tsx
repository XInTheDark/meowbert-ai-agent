import { Link2 } from "lucide-react";
import type { WorkspaceSourceSummary } from "../../sources/sourceTypes";
import type { SourceAttachFileMode, SourceAttachOptions } from "./useSourceAttachOptions";
import type { SourcePickerListing } from "./useSourcePickerListing";

function describeSourceSelection(selectedCount: number, fileMode: SourceAttachFileMode): string {
  if (selectedCount === 0) {
    return "No attachable items selected";
  }

  const noun = fileMode === "live_sync" ? "item" : "file";
  return `${selectedCount} ${noun}${selectedCount === 1 ? "" : "s"} selected`;
}

function describeImportMode(fileMode: SourceAttachFileMode, listing: SourcePickerListing): string {
  if (fileMode === "live_sync") {
    return "Live sync working copy";
  }
  if (listing.mode === "browse") {
    return "Copy import (browse)";
  }
  return listing.lookupMode === "path" ? "Copy import (path)" : "Copy import (search)";
}

function describeLiveSyncAvailability(sourceName: string, attachOptions: SourceAttachOptions): string {
  if (!attachOptions.canUseLiveSync) {
    return `This ${sourceName} connection is currently read-only. Reconnect it with write access to enable Live sync.`;
  }
  return attachOptions.fileMode === "live_sync"
    ? `Live sync keeps the imported file linked to the same ${sourceName} item so you or the agent can pull and push changes later.`
    : `Copy mode imports a static snapshot. Switch to Live sync if you want pull/push updates with the same ${sourceName} file.`;
}

/** The source, attach mode, selection and folder of the current picker view. */
export function SourceFilePickerDetailsPane(props: {
  source: WorkspaceSourceSummary;
  listing: SourcePickerListing;
  attachOptions: SourceAttachOptions;
  attachableCount: number;
}) {
  const { attachOptions, listing, source } = props;
  const accountLabel = source.connection.accountLabel?.trim() || source.name;

  return (
    <aside className="file-preview-pane source-file-picker-preview-pane">
      <div className="source-file-picker-preview-header">
        <strong>Details</strong>
      </div>

      <div className="source-file-picker-preview-grid">
        <div className="source-file-picker-preview-item">
          <span className="source-file-picker-preview-label">Source</span>
          <span className="source-file-picker-preview-value source-file-picker-preview-value-inline" title={accountLabel}>
            <Link2 size={14} />
            <span>{accountLabel}</span>
          </span>
        </div>

        <div className="source-file-picker-preview-item">
          <span className="source-file-picker-preview-label">Mode</span>
          <span className="source-file-picker-preview-value">
            {describeImportMode(attachOptions.fileMode, listing)}
          </span>
        </div>

        <div className="source-file-picker-preview-item">
          <span className="source-file-picker-preview-label">Selection</span>
          <span className="source-file-picker-preview-value">
            {describeSourceSelection(props.attachableCount, attachOptions.fileMode)}
          </span>
        </div>

        {listing.mode === "browse" ? (
          <div className="source-file-picker-preview-item">
            <span className="source-file-picker-preview-label">Folder</span>
            <span className="source-file-picker-preview-value" title={listing.currentFolderName}>
              {listing.currentFolderName}
            </span>
          </div>
        ) : null}
      </div>
      {attachOptions.supportsLiveSync ? (
        <div className="muted-text" style={{ fontSize: "0.78rem", lineHeight: 1.45 }}>
          {describeLiveSyncAvailability(source.name, attachOptions)}
        </div>
      ) : null}
    </aside>
  );
}
